import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import 'clinic_api.dart';
import 'models.dart';
import 'offline_store.dart';

class NurseSession extends ChangeNotifier {
  NurseSession(this.api, this.store) {
    _auth = api.auth.authStateChanges().listen(
      (user) => unawaited(_attach(user)),
    );
    _timer = Timer.periodic(
      const Duration(seconds: 30),
      (_) => unawaited(sync()),
    );
  }

  final ClinicApi api;
  final OfflineStore store;
  static const _uuid = Uuid();
  late final StreamSubscription<User?> _auth;
  late final Timer _timer;
  User? account;
  DirectorySnapshot? directory;
  List<VisitJob> pending = [];
  List<VisitJob> reexamConflicts = [];
  bool loading = true;
  bool approved = false;
  bool online = false;
  bool syncing = false;
  bool syncFailed = false;
  NurseFailure? accessError;
  bool _again = false;
  int _generation = 0;
  bool foreground = true;

  Future<void> signIn(String username, String password) async {
    final email = staffEmail(username);
    if (email == null || password.isEmpty) {
      throw NurseFailure.credentials;
    }
    await api.auth.signInWithEmailAndPassword(email: email, password: password);
  }

  Future<void> signOut() async {
    final uid = account?.uid;
    await api.auth.signOut();
    if (uid != null) await store.clearCachedPatients(uid);
  }

  Future<void> _attach(User? user) async {
    final generation = ++_generation;
    account = user;
    directory = null;
    pending = [];
    reexamConflicts = [];
    approved = online = syncing = syncFailed = false;
    accessError = null;
    loading = user != null;
    notifyListeners();
    if (user == null) return;
    try {
      final cached = await store.directory(user.uid);
      final queue = await store.jobs(user.uid);
      if (_generation != generation) return;
      pending = queue;
      if (cached != null) {
        directory = cached;
        approved = true;
        loading = false;
        notifyListeners();
      }
      await sync();
    } catch (_) {
      if (_generation == generation) {
        loading = false;
        accessError = NurseFailure.offlineStorage;
        notifyListeners();
      }
    }
  }

  Future<void> sync({bool full = false}) async {
    final uid = account?.uid;
    final generation = _generation;
    if (uid == null || !foreground) return;
    if (syncing) {
      _again = true;
      return;
    }
    syncing = true;
    notifyListeners();
    bool current() =>
        generation == _generation && api.auth.currentUser?.uid == uid;

    try {
      final role = await api.nurseRole(uid);
      if (!current()) return;
      if (!role) {
        approved = false;
        online = false;
        directory = null;
        accessError = NurseFailure.accessDenied;
        await store.clearCachedPatients(uid);
        return;
      }
      approved = true;
      accessError = null;
      loading = false;
      online = true;
      notifyListeners();

      final queue = await store.jobs(uid);
      var failed = false;
      final conflicts = <VisitJob>[];
      for (final job in queue) {
        if (!current()) return;
        try {
          final photos = await store.photos(uid, job.id);
          if (!current()) return;
          final visit = await api.syncJob(uid, job, photos);
          if (!current()) return;
          await store.completeJob(uid, job, visit, photos);
        } catch (error) {
          if (error == NurseFailure.reExamUnavailable) {
            conflicts.add(job);
          } else {
            failed = true;
          }
        }
      }
      if (!current()) return;
      pending = await store.jobs(uid);
      reexamConflicts = conflicts;
      syncFailed = failed && pending.isNotEmpty;
      notifyListeners();

      final previous = directory;
      final lastFull = previous?.fullSync;
      final snapshot = await api.scanDirectory(
        uid: uid,
        previous: previous,
        full:
            full ||
            lastFull == null ||
            DateTime.now().difference(lastFull) > const Duration(minutes: 30),
        onFirstPage: (partial) async {
          if (!current()) return;
          directory = partial;
          notifyListeners();
          await store.saveDirectory(uid, partial);
        },
      );
      if (!current()) return;
      directory = snapshot;
      await store.saveDirectory(uid, snapshot);
    } catch (error) {
      if (!current()) return;
      online = false;
      final denied =
          (error is FirebaseException &&
              {
                'permission-denied',
                'unauthenticated',
                'user-disabled',
                'user-token-expired',
              }.contains(error.code)) ||
          (error is ClinicRequestException &&
              {401, 403}.contains(error.status));
      if (denied) {
        approved = false;
        accessError = NurseFailure.signInAgain;
        directory = null;
        await store.clearCachedPatients(uid);
      } else if (!approved) {
        accessError = NurseFailure.verifyOnline;
      }
      if (pending.isNotEmpty) syncFailed = true;
    } finally {
      if (current()) {
        loading = false;
        syncing = false;
        notifyListeners();
        final retry = _again;
        _again = false;
        if (retry) unawaited(sync());
      }
    }
  }

  Future<void> chooseNewVisit(VisitJob job) async {
    final uid = account?.uid;
    if (uid == null || !approved) return;
    await store.classifyAsNewVisit(uid, job.id);
    if (account?.uid != uid) return;
    reexamConflicts = reexamConflicts
        .where((item) => item.id != job.id)
        .toList();
    pending = await store.jobs(uid);
    notifyListeners();
    unawaited(sync());
  }

  List<PatientEntry> get patients {
    final rows = {
      for (final patient in directory?.patients ?? <PatientEntry>[])
        patient.id: patient,
    };
    for (final job in pending.where((job) => job.existingVisit == null)) {
      final patient =
          rows[job.patientId] ??
          (job.newPatient == null
              ? null
              : PatientEntry.read(job.patientId, job.newPatient!));
      if (patient != null) rows[job.patientId] = patient.withPending(job);
    }
    return rows.values.toList()
      ..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
  }

  Future<void> queue({
    PatientEntry? patient,
    Json? newPatient,
    String? existingVisit,
    bool resolveVisitByDate = false,
    List<QueuedPhoto> photos = const [],
    String requestedKind = 'regular',
    required String date,
  }) async {
    final uid = account?.uid;
    if (uid == null || !approved) {
      throw NurseFailure.accountRequired;
    }
    if (patient == null && newPatient == null) {
      throw StateError('Choose a patient.');
    }
    if (date != clinicDay()) throw NurseFailure.dayChanged;
    if (existingVisit != null && photos.isEmpty) {
      throw NurseFailure.missingPhoto;
    }
    if (photos.length > 8 ||
        photos.any((photo) => photo.bytes.length > 900000)) {
      throw NurseFailure.photoLimit;
    }
    final now = DateTime.fromMillisecondsSinceEpoch(
      DateTime.now().millisecondsSinceEpoch,
      isUtc: true,
    );
    final job = VisitJob(
      id: _uuid.v4(),
      patientId: patient?.id ?? _uuid.v4(),
      patientName: patient?.name ?? newPatient!['fullName'] as String,
      date: date,
      createdAt: now.toIso8601String(),
      newPatient: newPatient,
      existingVisit: existingVisit,
      resolveVisitByDate: resolveVisitByDate,
      requestedKind: existingVisit == null ? requestedKind : null,
    );
    await store.queue(uid, job, photos);
    if (account?.uid != uid) return;
    pending = await store.jobs(uid);
    notifyListeners();
    unawaited(sync());
  }

  List<VisitEntry> withPendingVisits(String patient, List<VisitEntry> saved) {
    final savedDays = saved.map((visit) => visit.date).toSet();
    final entries = {
      for (final job in pending.where(
        (job) =>
            job.patientId == patient &&
            job.existingVisit == null &&
            !savedDays.contains(job.date),
      ))
        job.id: VisitEntry(job.id, job.date, job.createdAt, job.requestedKind),
      for (final visit in saved) visit.id: visit,
    };
    return entries.values.toList()..sort((a, b) {
      final day = b.date.compareTo(a.date);
      return day == 0 ? b.createdAt.compareTo(a.createdAt) : day;
    });
  }

  @override
  void dispose() {
    _generation++;
    _auth.cancel();
    _timer.cancel();
    api.client.close();
    super.dispose();
  }
}
