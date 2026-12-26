import 'dart:convert';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:http/http.dart' as http;

import 'models.dart';

class ClinicApi {
  ClinicApi(this.auth, this.db, {http.Client? client})
    : client = client ?? http.Client();
  final FirebaseAuth auth;
  final FirebaseFirestore db;
  final http.Client client;
  static const server = GetOptions(source: Source.server);
  static const _fieldNames = [
    'fullName',
    'phones',
    'phone',
    'lastVisitDate',
    '`last visit`',
    'lastVisit',
    'freeReExam',
    'reExamWindow',
    'directoryUpdatedAt',
  ];
  static const _timeout = Duration(seconds: 14);

  CollectionReference<Json> get patients => db.collection('patients');
  CollectionReference<Json> _visits(String patient) =>
      patients.doc(patient).collection('visits');

  Future<bool> nurseRole(String uid) async {
    final snapshot = await db
        .collection('users')
        .doc(uid)
        .get(server)
        .timeout(_timeout);
    return snapshot.data()?['role'] == 'nurse';
  }

  Future<Json?> profile(String patient) async =>
      (await patients.doc(patient).get(server).timeout(_timeout)).data();

  Future<void> saveProfile(String patient, Json values) => patients
      .doc(patient)
      .update({...values, 'directoryUpdatedAt': FieldValue.serverTimestamp()})
      .timeout(_timeout);

  Future<List<VisitEntry>> visits(String patient) async {
    final snapshot = await _visits(patient).get(server).timeout(_timeout);
    return snapshot.docs
        .map((doc) => VisitEntry.read(doc.id, doc.data()))
        .toList()
      ..sort((a, b) {
        final day = b.date.compareTo(a.date);
        return day != 0 ? day : b.createdAt.compareTo(a.createdAt);
      });
  }

  Future<DirectorySnapshot> scanDirectory({
    required String uid,
    required DirectorySnapshot? previous,
    required bool full,
    required Future<void> Function(DirectorySnapshot) onFirstPage,
  }) async {
    final user = auth.currentUser;
    if (user?.uid != uid) throw StateError('The clinic account changed.');
    final token = await user!.getIdToken();
    if (token == null) {
      throw StateError('Sign in to sync the clinic directory.');
    }
    const origin = String.fromEnvironment(
      'CLINIC_FIRESTORE_ORIGIN',
      defaultValue: 'https://firestore.googleapis.com',
    );
    final project = Uri.encodeComponent(db.app.options.projectId);
    final url = Uri.parse(
      '$origin/v1/projects/$project/databases/(default)/documents:runQuery',
    );
    final since = full ? null : previous?.readTime;
    final records = <String, PatientEntry>{
      if (since != null)
        for (final patient in previous!.patients) patient.id: patient,
    };
    String? readTime;
    List<Json>? cursor;
    const size = 100;
    do {
      if (auth.currentUser?.uid != uid) {
        throw StateError('The clinic account changed.');
      }
      final response = await client
          .post(
            url,
            headers: {
              'Authorization': 'Bearer $token',
              'Content-Type': 'application/json',
            },
            body: jsonEncode({
              'structuredQuery': {
                'select': {
                  'fields': [
                    for (final field in _fieldNames) {'fieldPath': field},
                  ],
                },
                'from': [
                  {'collectionId': 'patients'},
                ],
                'orderBy': [
                  if (since != null)
                    {
                      'field': {'fieldPath': 'directoryUpdatedAt'},
                      'direction': 'ASCENDING',
                    },
                  {
                    'field': {'fieldPath': '__name__'},
                    'direction': 'ASCENDING',
                  },
                ],
                if (since != null)
                  'where': {
                    'fieldFilter': {
                      'field': {'fieldPath': 'directoryUpdatedAt'},
                      'op': 'GREATER_THAN',
                      'value': {'timestampValue': since},
                    },
                  },
                if (cursor != null)
                  'startAt': {'values': cursor, 'before': false},
                'limit': size,
              },
              'readTime': ?readTime,
            }),
          )
          .timeout(_timeout);
      if (response.statusCode != 200) {
        throw ClinicRequestException(response.statusCode);
      }
      final rows = (jsonDecode(utf8.decode(response.bodyBytes)) as List)
          .cast<Json>();
      final documents = <Json>[];
      for (final row in rows) {
        readTime ??= row['readTime'] as String?;
        final document = row['document'] as Json?;
        if (document == null) continue;
        documents.add(document);
        final id = (document['name'] as String).split('/').last;
        final raw = (document['fields'] as Json?) ?? {};
        records[id] = PatientEntry.read(
          id,
          raw.map((key, value) => MapEntry(key, _readValue(value as Json))),
        );
      }
      if (cursor == null && since == null && previous == null) {
        await onFirstPage(DirectorySnapshot(_sorted(records.values)));
      }
      if (documents.length < size) break;
      final last = documents.last;
      cursor = [
        if (since != null)
          {
            'timestampValue':
                last['fields']['directoryUpdatedAt']['timestampValue'],
          },
        {'referenceValue': last['name']},
      ];
    } while (true);
    return DirectorySnapshot(
      _sorted(records.values),
      readTime: readTime ?? previous?.readTime,
      fullSync: since == null ? DateTime.now() : previous?.fullSync,
    );
  }

  static List<PatientEntry> _sorted(Iterable<PatientEntry> records) =>
      records.toList()
        ..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));

  static Object? _readValue(Json value) {
    if (value['timestampValue'] case final String timestamp) {
      return DateTime.tryParse(timestamp)?.toLocal();
    }
    if (value['arrayValue'] case final Json array) {
      return (array['values'] as List? ?? [])
          .map((item) => _readValue(item as Json))
          .toList();
    }
    if (value['mapValue'] case final Json map) {
      final fields = map['fields'] as Json? ?? {};
      return fields.map(
        (key, value) => MapEntry(key, _readValue(value as Json)),
      );
    }
    return value['stringValue'] ?? value['booleanValue'];
  }

  static Json _normalDates(Json data) {
    final last = data['last visit'] ?? data['lastVisit'];
    return last is Timestamp ? {...data, 'last visit': last.toDate()} : data;
  }

  Future<void> syncJob(
    String uid,
    VisitJob job,
    List<QueuedPhoto> photos,
  ) async {
    if (auth.currentUser?.uid != uid) {
      throw StateError('The clinic account changed.');
    }
    if (job.existingVisit == null) await _recordVisit(job);
    if (auth.currentUser?.uid != uid) {
      throw StateError('The clinic account changed.');
    }
    if (photos.isEmpty) return;
    final visit = _visits(job.patientId).doc(job.existingVisit ?? job.id);
    final batch = db.batch();
    for (final photo in photos) {
      batch.set(visit.collection('prescriptionPhotos').doc(photo.id), {
        'uploadedBy': uid,
        'bytes': Blob(photo.bytes),
      });
    }
    await batch.commit().timeout(_timeout);
  }

  Future<void> _recordVisit(VisitJob job) async {
    final patient = patients.doc(job.patientId);
    final visits = _visits(job.patientId);
    final visit = visits.doc(job.id);
    final event = PolicyEvent(job.id, job.date, job.createdAt);

    for (var attempt = 0; attempt < 5; attempt++) {
      final before = await patient.get(server).timeout(_timeout);
      final prior = before.data() ?? {};
      final revision = prior['reExamRevision'] ?? 0;
      final last = prior['lastReExamEvent'];
      final late =
          last is Map &&
          event.compareTo(
                PolicyEvent.read(
                  last['id'] as String? ?? '',
                  last.cast<String, dynamic>(),
                ),
              ) <
              0;
      final earlierVisits = late
          ? (await visits.get(server).timeout(_timeout)).docs
                .where(
                  (doc) =>
                      doc.data()['kind'] == 'regular' ||
                      doc.data()['kind'] == 'free-reexam',
                )
                .toList()
          : <QueryDocumentSnapshot<Json>>[];
      final grants = late
          ? (await patient
                    .collection('reExamGrants')
                    .get(server)
                    .timeout(_timeout))
                .docs
          : <QueryDocumentSnapshot<Json>>[];

      final committed = await db
          .runTransaction<bool>((tx) async {
            if ((await tx.get(visit)).exists) return true;
            final current = await tx.get(patient);
            final values = _normalDates(current.data() ?? {});
            if ((values['reExamRevision'] ?? 0) != revision) return false;
            if (current.exists == (job.newPatient != null)) {
              throw StateError(
                current.exists
                    ? 'This patient already exists.'
                    : 'This patient is no longer in the clinic directory.',
              );
            }

            final existingWindow = currentWindow(values);
            final baseline = revision != 0
                ? ReExamWindow.read(values['legacyReExamWindow'])
                : existingWindow;
            final delta = applyVisitPolicy(existingWindow, event);
            final replay = late
                ? replayVisitPolicy(baseline, [
                    for (final old in earlierVisits)
                      PolicyEvent.read(old.id, old.data()),
                    for (final grant in grants)
                      PolicyEvent.read(grant.id, grant.data(), grant: true),
                    event,
                  ])
                : null;
            final kind = replay?.kinds[job.id] ?? delta.kind;
            final date = DateTime.parse(job.date);
            final lastVisit = clinicDate(values);

            tx.set(visit, {
              'patientId': job.patientId,
              'patientName':
                  values['fullName'] ??
                  job.newPatient?['fullName'] ??
                  job.patientName,
              'dateStr': job.date,
              'date': Timestamp.fromDate(date),
              'createdAt': job.createdAt,
              'kind': kind,
            });
            if (replay != null) {
              for (final old in earlierVisits) {
                final newKind = replay.kinds[old.id];
                if (newKind != null && newKind != old.data()['kind']) {
                  tx.update(old.reference, {'kind': newKind});
                }
              }
            }
            tx.set(patient, {
              ...?job.newPatient,
              if (lastVisit == null || lastVisit.compareTo(job.date) <= 0) ...{
                'lastVisitDate': job.date,
                'last visit': Timestamp.fromDate(date),
              },
              'reExamWindow': (replay?.window ?? delta.window).json,
              'legacyReExamWindow': baseline?.json,
              'lastReExamEvent': (replay?.latest ?? event).json,
              'reExamRevision': (revision as num).toInt() + 1,
              'directoryUpdatedAt': FieldValue.serverTimestamp(),
            }, SetOptions(merge: true));
            return true;
          })
          .timeout(_timeout);
      if (committed) return;
    }
    throw StateError(
      'Another check-in was recorded at the same time. Try syncing again.',
    );
  }
}

class ClinicRequestException implements Exception {
  const ClinicRequestException(this.status);
  final int status;
}
