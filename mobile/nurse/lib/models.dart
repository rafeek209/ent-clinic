import 'dart:typed_data';

typedef Json = Map<String, dynamic>;

String dayString(DateTime value) =>
    '${value.year.toString().padLeft(4, '0')}-${value.month.toString().padLeft(2, '0')}-${value.day.toString().padLeft(2, '0')}';

String latinDigits(String value) =>
    value.replaceAllMapped(RegExp(r'[٠-٩۰-۹]'), (match) {
      final digit = match[0]!.codeUnitAt(0);
      final zero = digit < 0x06f0 ? 0x0660 : 0x06f0;
      return (digit - zero).toString();
    });

String? staffEmail(String input) {
  final username = latinDigits(input.trim().toLowerCase());
  return RegExp(r'^[a-z0-9][a-z0-9._-]{0,31}$').hasMatch(username)
      ? '$username@staff.ent-clinic.invalid'
      : null;
}

class ReExamWindow {
  const ReExamWindow(this.startsOn, this.expiresOn, this.used);
  final String startsOn;
  final String expiresOn;
  final bool used;

  factory ReExamWindow.open(String date) {
    final utc = DateTime.parse('${date}T00:00:00Z');
    return ReExamWindow(
      date,
      dayString(utc.add(const Duration(days: 30))),
      false,
    );
  }

  static ReExamWindow? read(Object? value) {
    if (value is! Map ||
        value['startsOn'] is! String ||
        value['expiresOn'] is! String) {
      return null;
    }
    return ReExamWindow(
      value['startsOn'] as String,
      value['expiresOn'] as String,
      value['used'] == true,
    );
  }

  bool available(String date) =>
      !used && startsOn.compareTo(date) <= 0 && expiresOn.compareTo(date) >= 0;

  Json get json => {'startsOn': startsOn, 'expiresOn': expiresOn, 'used': used};
}

class PolicyEvent implements Comparable<PolicyEvent> {
  const PolicyEvent(this.id, this.date, this.createdAt, {this.grant = false});
  final String id;
  final String date;
  final String createdAt;
  final bool grant;

  factory PolicyEvent.read(String id, Json data, {bool grant = false}) =>
      PolicyEvent(
        id,
        data['dateStr'] as String? ?? '',
        data['createdAt'] as String? ?? '',
        grant: grant,
      );

  Json get json => {
    'id': id,
    'dateStr': date,
    'createdAt': createdAt,
    'type': grant ? 'grant' : 'visit',
  };

  @override
  int compareTo(PolicyEvent other) {
    final byDate = date.compareTo(other.date);
    if (byDate != 0) return byDate;
    final byTime = createdAt.compareTo(other.createdAt);
    return byTime == 0 ? id.compareTo(other.id) : byTime;
  }
}

({ReExamWindow window, String kind}) applyVisitPolicy(
  ReExamWindow? window,
  PolicyEvent event,
) {
  if (event.grant ||
      window == null ||
      event.date.compareTo(window.expiresOn) > 0) {
    return (window: ReExamWindow.open(event.date), kind: 'regular');
  }
  if (window.available(event.date)) {
    return (
      window: ReExamWindow(window.startsOn, window.expiresOn, true),
      kind: 'free-reexam',
    );
  }
  return (window: window, kind: 'regular');
}

({ReExamWindow window, PolicyEvent latest, Map<String, String> kinds})
replayVisitPolicy(ReExamWindow? baseline, Iterable<PolicyEvent> events) {
  final ordered = events.toList()..sort();
  var window = baseline;
  final kinds = <String, String>{};
  for (final event in ordered) {
    final outcome = applyVisitPolicy(window, event);
    window = outcome.window;
    if (!event.grant) kinds[event.id] = outcome.kind;
  }
  return (window: window!, latest: ordered.last, kinds: kinds);
}

class PatientEntry {
  const PatientEntry({
    required this.id,
    required this.name,
    required this.phones,
    this.lastVisit,
    this.reExam,
    this.pending = false,
  });
  final String id;
  final String name;
  final List<String> phones;
  final String? lastVisit;
  final ReExamWindow? reExam;
  final bool pending;

  factory PatientEntry.read(String id, Json data) {
    final rawPhones = data['phones'];
    final phone = data['phone'];
    final phones =
        (rawPhones is List && rawPhones.isNotEmpty
                ? rawPhones.whereType<String>()
                : [if (phone is String) phone])
            .where((value) => value.trim().isNotEmpty && value != 'N/A')
            .toList();
    final date = clinicDate(data);
    return PatientEntry(
      id: id,
      name: data['fullName'] as String? ?? '',
      phones: phones,
      lastVisit: date,
      reExam: currentWindow(data, date),
    );
  }

  PatientEntry withPending(String date) => PatientEntry(
    id: id,
    name: name,
    phones: phones,
    pending: true,
    lastVisit: lastVisit == null || lastVisit!.compareTo(date) < 0
        ? date
        : lastVisit,
  );

  Json get json => {
    'id': id,
    'fullName': name,
    'phones': phones,
    'lastVisitDate': lastVisit,
    'reExamWindow': reExam?.json,
  };

  bool get freeReExam => reExam?.available(dayString(DateTime.now())) ?? false;
}

String? clinicDate(Json data) {
  final value =
      data['lastVisitDate'] ?? data['last visit'] ?? data['lastVisit'];
  if (value is DateTime) return dayString(value.toLocal());
  if (value is String && value.length >= 10) return value.substring(0, 10);
  return null;
}

ReExamWindow? currentWindow(Json data, [String? date]) {
  if (data.containsKey('reExamWindow')) {
    return ReExamWindow.read(data['reExamWindow']);
  }
  final last = date ?? clinicDate(data);
  return data['freeReExam'] == true && last != null
      ? ReExamWindow.open(last)
      : null;
}

class VisitEntry {
  const VisitEntry(this.id, this.date, this.createdAt, this.kind);
  final String id;
  final String date;
  final String createdAt;
  final String? kind;

  factory VisitEntry.read(String id, Json data) => VisitEntry(
    id,
    data['dateStr'] as String? ?? '',
    data['createdAt'] as String? ?? '',
    data['kind'] as String?,
  );

  Json get json => {
    'id': id,
    'dateStr': date,
    'createdAt': createdAt,
    'kind': kind,
  };
}

enum NurseFailure implements Exception {
  credentials,
  accountRequired,
  missingPhoto,
  photoLimit,
  alreadyRecorded,
  accessDenied,
  signInAgain,
  verifyOnline,
  offlineStorage,
}

VisitEntry? visitForDay(Iterable<VisitEntry> visits, String date) =>
    visits.where((visit) => visit.date == date).firstOrNull;

class VisitJob {
  const VisitJob({
    required this.id,
    required this.patientId,
    required this.patientName,
    required this.date,
    required this.createdAt,
    this.newPatient,
    this.existingVisit,
    this.resolveVisitByDate = false,
  });
  final String id;
  final String patientId;
  final String patientName;
  final String date;
  final String createdAt;
  final Json? newPatient;
  final String? existingVisit;
  final bool resolveVisitByDate;

  VisitJob attachTo(String visit, {required bool provisional}) => VisitJob(
    id: id,
    patientId: patientId,
    patientName: patientName,
    date: date,
    createdAt: createdAt,
    newPatient: newPatient,
    existingVisit: visit,
    resolveVisitByDate: provisional,
  );

  factory VisitJob.read(Json data) => VisitJob(
    id: data['id'] as String,
    patientId: data['patientId'] as String,
    patientName: data['patientName'] as String,
    date: data['dateStr'] as String,
    createdAt: data['createdAt'] as String,
    newPatient: (data['newPatient'] as Map?)?.cast<String, dynamic>(),
    existingVisit: data['existingVisit'] as String?,
    resolveVisitByDate: data['resolveVisitByDate'] == true,
  );

  Json get json => {
    'id': id,
    'patientId': patientId,
    'patientName': patientName,
    'dateStr': date,
    'createdAt': createdAt,
    'newPatient': newPatient,
    'existingVisit': existingVisit,
    'resolveVisitByDate': resolveVisitByDate,
  };
}

class QueuedPhoto {
  const QueuedPhoto(this.id, this.bytes);
  final String id;
  final Uint8List bytes;
}

class DirectorySnapshot {
  const DirectorySnapshot(this.patients, {this.readTime, this.fullSync});
  final List<PatientEntry> patients;
  final String? readTime;
  final DateTime? fullSync;

  factory DirectorySnapshot.read(Json data) => DirectorySnapshot(
    (data['patients'] as List)
        .map(
          (row) => PatientEntry.read(
            row['id'] as String,
            (row as Map).cast<String, dynamic>(),
          ),
        )
        .toList(),
    readTime: data['readTime'] as String?,
    fullSync: DateTime.tryParse(data['fullSync'] as String? ?? ''),
  );

  Json get json => {
    'patients': patients.map((patient) => patient.json).toList(),
    'readTime': readTime,
    'fullSync': fullSync?.toIso8601String(),
  };
}

String _searchText(String value) =>
    latinDigits(value)
        .toLowerCase()
        .replaceAll(RegExp(r'[أإآٱ]'), 'ا')
        .replaceAll('ى', 'ي')
        .replaceAll('ة', 'ه')
        .replaceAll(RegExp(r'[\u064B-\u065F\u0670\u0640]'), '')
        .replaceAll(RegExp(r'[^a-z0-9\u0600-\u06ff\s]'), ' ')
        .trim();

List<PatientEntry> findPatients(Iterable<PatientEntry> patients, String query) {
  final text = _searchText(query);
  if (text.isEmpty) return patients.toList();
  if (RegExp(r'^\d[\d\s]*$').hasMatch(text)) {
    final digits = text.replaceAll(' ', '');
    return patients
        .where(
          (patient) => patient.phones.any(
            (phone) =>
                latinDigits(phone)
                    .replaceAll(RegExp(r'\D'), '')
                    .contains(digits),
          ),
        )
        .toList();
  }
  final terms = text.split(RegExp(r'\s+'));
  return patients.where((patient) {
    final name = _searchText(patient.name);
    return terms.every(name.contains);
  }).toList();
}
