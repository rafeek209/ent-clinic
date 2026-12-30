import 'dart:typed_data';

typedef Json = Map<String, dynamic>;

String dayString(DateTime value) =>
    '${value.year.toString().padLeft(4, '0')}-${value.month.toString().padLeft(2, '0')}-${value.day.toString().padLeft(2, '0')}';

// Match the Cairo calendar used for visit dates in the clinic database.
String clinicDay([DateTime? instant]) {
  final standard = (instant ?? DateTime.now()).toUtc().add(
    const Duration(hours: 2),
  );
  DateTime lastFriday(int month) {
    final last = DateTime.utc(standard.year, month + 1, 0);
    return last.subtract(Duration(days: (last.weekday - DateTime.friday) % 7));
  }

  final summer =
      !standard.isBefore(lastFriday(4)) &&
      standard.isBefore(lastFriday(10).subtract(const Duration(hours: 1)));
  return dayString(summer ? standard.add(const Duration(hours: 1)) : standard);
}

// Same baseline as the website for profiles saved before age tracking.
({int years, int months}) currentAge(Json profile, String today) {
  final start = DateTime.tryParse(
    profile['ageRecordedOn'] as String? ?? '2026-12-30',
  );
  final end = DateTime.parse(today);
  final years = int.tryParse(profile['age'].toString()) ?? 0;
  final months = int.tryParse(profile['ageMonths'].toString()) ?? 0;
  var total = years * 12 + months;
  if (start != null && end.isAfter(start)) {
    total += (end.year - start.year) * 12 + end.month - start.month;
    final lastDay = DateTime(end.year, end.month + 1, 0).day;
    if (end.day < start.day && end.day < lastDay) total--;
  }
  return (years: total ~/ 12, months: total % 12);
}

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
  const PolicyEvent(
    this.id,
    this.date,
    this.createdAt, {
    this.grant = false,
    this.requestedKind,
  });
  final String id;
  final String date;
  final String createdAt;
  final bool grant;
  final String? requestedKind;

  factory PolicyEvent.read(String id, Json data, {bool grant = false}) =>
      PolicyEvent(
        id,
        data['dateStr'] as String? ?? '',
        data['createdAt'] as String? ?? '',
        grant: grant,
        requestedKind: data['requestedKind'] as String?,
      );

  Json get json => {
    'id': id,
    'dateStr': date,
    'createdAt': createdAt,
    'type': grant ? 'grant' : 'visit',
    if (requestedKind != null) 'requestedKind': requestedKind,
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
  if (event.requestedKind != 'regular' && window.available(event.date)) {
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
    this.address = '',
    this.lastVisit,
    this.reExam,
    this.pending = false,
  });
  final String id;
  final String name;
  final String address;
  final String? lastVisit;
  final ReExamWindow? reExam;
  final bool pending;

  factory PatientEntry.read(String id, Json data) {
    final date = clinicDate(data);
    return PatientEntry(
      id: id,
      name: data['fullName'] as String? ?? '',
      address: data['address'] as String? ?? '',
      lastVisit: date,
      reExam: currentWindow(data, date),
    );
  }

  PatientEntry withPending(VisitJob visit) => PatientEntry(
    id: id,
    name: name,
    address: address,
    pending: true,
    lastVisit: lastVisit == null || lastVisit!.compareTo(visit.date) < 0
        ? visit.date
        : lastVisit,
    reExam: applyVisitPolicy(
      reExam,
      PolicyEvent(
        visit.id,
        visit.date,
        visit.createdAt,
        requestedKind: visit.requestedKind,
      ),
    ).window,
  );

  Json get json => {
    'id': id,
    'fullName': name,
    'address': address,
    'lastVisitDate': lastVisit,
    'reExamWindow': reExam?.json,
  };

  bool get freeReExam => reExam?.available(clinicDay()) ?? false;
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
  dayChanged,
  accessDenied,
  signInAgain,
  verifyOnline,
  offlineStorage,
  reExamUnavailable,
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
    this.requestedKind,
  });
  final String id;
  final String patientId;
  final String patientName;
  final String date;
  final String createdAt;
  final Json? newPatient;
  final String? existingVisit;
  final bool resolveVisitByDate;
  final String? requestedKind;

  VisitJob attachTo(String visit, {required bool provisional}) => VisitJob(
    id: id,
    patientId: patientId,
    patientName: patientName,
    date: date,
    createdAt: createdAt,
    newPatient: newPatient,
    existingVisit: visit,
    resolveVisitByDate: provisional,
    requestedKind: requestedKind,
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
    requestedKind: data['requestedKind'] as String?,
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
    'requestedKind': requestedKind,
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
    fullSync: data['addressProjection'] == true
        ? DateTime.tryParse(data['fullSync'] as String? ?? '')
        : null,
  );

  Json get json => {
    'patients': patients.map((patient) => patient.json).toList(),
    'readTime': readTime,
    'fullSync': fullSync?.toIso8601String(),
    'addressProjection': true,
  };
}

String normalizePatientSearch(String value) => latinDigits(value)
    .toLowerCase()
    .replaceAll(RegExp(r'[أإآٱ]'), 'ا')
    .replaceAll(RegExp(r'[ىئی]'), 'ي')
    .replaceAll(RegExp(r'[ةہ]'), 'ه')
    .replaceAll('ؤ', 'و')
    .replaceAll('ک', 'ك')
    .replaceAll(
      RegExp(r'[\u0610-\u061A\u064B-\u065F\u0670\u0640\u06D6-\u06ED]'),
      '',
    )
    .replaceAll(RegExp(r'[^a-z0-9\u0621-\u06ff\s]'), ' ')
    .replaceAll(RegExp(r'\s+'), ' ')
    .trim();

List<PatientEntry> findPatients(Iterable<PatientEntry> patients, String query) {
  final text = normalizePatientSearch(query);
  final terms = text.isEmpty ? <String>[] : text.split(' ');
  final acrossDirectory = text.isNotEmpty;
  final today = clinicDay();
  final hits = <({PatientEntry patient, int score})>[];
  for (final patient in patients) {
    if (!acrossDirectory &&
        (!patient.freeReExam || patient.lastVisit == today)) {
      continue;
    }
    final name = normalizePatientSearch(patient.name);
    final address = normalizePatientSearch(patient.address);
    final words = '$name $address'.split(' ');
    if (!terms.every(
      (term) => words.any(
        (word) =>
            word.contains(term) ||
            (term.length >= 4 && _withinOneEdit(term, word)),
      ),
    )) {
      continue;
    }
    final score = text.isEmpty
        ? 0
        : name == text
        ? 4
        : name.startsWith(text)
        ? 3
        : name.contains(text)
        ? 2
        : address.contains(text)
        ? 1
        : 0;
    hits.add((patient: patient, score: score));
  }
  hits.sort((a, b) {
    final relevance = b.score.compareTo(a.score);
    return relevance != 0
        ? relevance
        : a.patient.name.compareTo(b.patient.name);
  });
  return hits.map((hit) => hit.patient).toList();
}

bool _withinOneEdit(String term, String word) {
  if ((term.length - word.length).abs() > 1) return false;
  if (term.length == word.length) {
    var differences = 0;
    for (var index = 0; index < term.length; index++) {
      if (term[index] != word[index] && ++differences > 1) return false;
    }
    return true;
  }
  final shorter = term.length < word.length ? term : word;
  final longer = term.length < word.length ? word : term;
  var matched = 0;
  for (var index = 0; index < longer.length; index++) {
    if (matched < shorter.length && shorter[matched] == longer[index]) {
      matched++;
    }
  }
  return matched == shorter.length;
}

class ActiveService {
  const ActiveService(this.id, this.patientName, this.name, this.price);
  final String id;
  final String patientName;
  final String name;
  final int price;
}

class ServiceChanged implements Exception {}

bool validateAgePart(String? value, String other, int maximum) {
  final input = latinDigits(value?.trim() ?? '');
  if (input.isEmpty) return other.trim().isNotEmpty;
  final number = int.tryParse(input);
  return number != null && number >= 0 && number <= maximum;
}
