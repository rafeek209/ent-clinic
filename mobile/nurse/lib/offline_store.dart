import 'dart:convert';
import 'dart:typed_data';

import 'package:path/path.dart' as path;
import 'package:sqflite/sqflite.dart';

import 'models.dart';

class OfflineStore {
  OfflineStore._(this._db);
  final Database _db;

  static Future<OfflineStore> open() async {
    final db = await openDatabase(
      path.join(await getDatabasesPath(), 'clinic_nurse.db'),
      version: 3,
      onConfigure: (db) => db.execute('PRAGMA foreign_keys = ON'),
      onCreate: (db, _) async {
        await db.execute(
          'CREATE TABLE directory (uid TEXT PRIMARY KEY, value TEXT NOT NULL)',
        );
        await db.execute(
          'CREATE TABLE history (uid TEXT NOT NULL, patient TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (uid, patient))',
        );
        await db.execute(
          'CREATE TABLE jobs (uid TEXT NOT NULL, id TEXT NOT NULL, created TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (uid, id))',
        );
        await db.execute(
          'CREATE TABLE photos (uid TEXT NOT NULL, job TEXT NOT NULL, id TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (uid, job, id), FOREIGN KEY (uid, job) REFERENCES jobs(uid, id) ON DELETE CASCADE)',
        );
        await _createVisitPhotosAndPreferences(db);
      },
      onUpgrade: (db, oldVersion, _) async {
        if (oldVersion < 2) await _createVisitPhotosAndPreferences(db);
        if (oldVersion < 3) {
          // Retire the test directory once. Keep visits entered after the cutoff
          // on devices that upgrade later; queued photos cascade with their jobs.
          await db.delete('directory');
          await db.delete('history');
          await db.delete('visit_photos');
          await db.delete(
            'jobs',
            where: 'julianday(created) < julianday(?)',
            whereArgs: ['2027-01-01T19:00:52Z'],
          );
        }
      },
    );
    // Purge old gallery copies on launch. Unsynced images live in the separate jobs queue.
    final today = clinicDay();
    await db.transaction((tx) async {
      final datePattern = '%"dateStr":"$today"%';
      await tx.delete(
        'history',
        where: 'value NOT LIKE ?',
        whereArgs: [datePattern],
      );
      await tx.delete(
        'visit_photos',
        where: '''
        NOT EXISTS (SELECT 1 FROM history h
          WHERE h.uid = visit_photos.uid AND h.patient = visit_photos.patient
          AND instr(h.value, '"id":"' || visit_photos.visit || '"') > 0)
      ''',
      );
      final rows = await tx.query(
        'history',
        columns: ['uid', 'patient', 'value'],
        where: 'value LIKE ?',
        whereArgs: ['%},{%'],
      );
      for (final row in rows) {
        final uid = row['uid'] as String;
        final patient = row['patient'] as String;
        final entries = jsonDecode(row['value'] as String) as List;
        final current = entries
            .where((entry) => entry['dateStr'] == today)
            .toList();
        if (current.length == entries.length) continue;
        await tx.update(
          'history',
          {'value': jsonEncode(current)},
          where: 'uid = ? AND patient = ?',
          whereArgs: [uid, patient],
        );
        await tx.delete(
          'visit_photos',
          where: 'uid = ? AND patient = ? AND visit != ?',
          whereArgs: [uid, patient, current.isEmpty ? '' : current.first['id']],
        );
      }
    });
    return OfflineStore._(db);
  }

  static Future<void> _createVisitPhotosAndPreferences(Database db) async {
    await db.execute(
      'CREATE TABLE visit_photos (uid TEXT NOT NULL, patient TEXT NOT NULL, visit TEXT NOT NULL, id TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (uid, patient, visit, id))',
    );
    await db.execute(
      'CREATE TABLE preferences (name TEXT PRIMARY KEY, value TEXT NOT NULL)',
    );
  }

  Future<Map<String, String>> preferences() async => {
    for (final row in await _db.query('preferences'))
      row['name'] as String: row['value'] as String,
  };

  Future<void> savePreference(String name, String value) async {
    await _db.insert('preferences', {
      'name': name,
      'value': value,
    }, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<DirectorySnapshot?> directory(String uid) async {
    final rows = await _db.query(
      'directory',
      columns: ['value'],
      where: 'uid = ?',
      whereArgs: [uid],
    );
    return rows.isEmpty
        ? null
        : DirectorySnapshot.read(
            jsonDecode(rows.single['value'] as String) as Json,
          );
  }

  Future<void> saveDirectory(String uid, DirectorySnapshot snapshot) async {
    await _db.insert('directory', {
      'uid': uid,
      'value': jsonEncode(snapshot.json),
    }, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<List<VisitEntry>?> history(String uid, String patient) async {
    return _readHistory(_db, uid, patient);
  }

  Future<List<VisitEntry>?> _readHistory(
    DatabaseExecutor db,
    String uid,
    String patient,
  ) async {
    final rows = await db.query(
      'history',
      columns: ['value'],
      where: 'uid = ? AND patient = ?',
      whereArgs: [uid, patient],
    );
    if (rows.isEmpty) return null;
    final entries = jsonDecode(rows.single['value'] as String) as List;
    return entries
        .map((entry) => VisitEntry.read(entry['id'] as String, entry as Json))
        .toList();
  }

  Future<void> saveHistory(
    String uid,
    String patient,
    List<VisitEntry> visits,
  ) async {
    await _writeHistory(_db, uid, patient, visits);
  }

  Future<void> _writeHistory(
    DatabaseExecutor db,
    String uid,
    String patient,
    List<VisitEntry> visits,
  ) async {
    await db.insert('history', {
      'uid': uid,
      'patient': patient,
      'value': jsonEncode(
        visits
            .where((visit) => visit.date == clinicDay())
            .map((visit) => visit.json)
            .toList(),
      ),
    }, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<void> clearCachedPatients(String uid) async {
    await _db.transaction((tx) async {
      await tx.delete('directory', where: 'uid = ?', whereArgs: [uid]);
      await tx.delete('history', where: 'uid = ?', whereArgs: [uid]);
      await tx.delete('visit_photos', where: 'uid = ?', whereArgs: [uid]);
    });
  }

  Future<List<VisitJob>> jobs(String uid) async {
    return _readJobs(_db, uid);
  }

  Future<List<VisitJob>> _readJobs(DatabaseExecutor db, String uid) async {
    final rows = await db.query(
      'jobs',
      columns: ['value'],
      where: 'uid = ?',
      whereArgs: [uid],
      orderBy: 'created, id',
    );
    return rows
        .map((row) => VisitJob.read(jsonDecode(row['value'] as String) as Json))
        .toList();
  }

  Future<void> classifyAsNewVisit(String uid, String jobId) async {
    await _db.transaction((tx) async {
      final job = (await _readJobs(
        tx,
        uid,
      )).where((item) => item.id == jobId).firstOrNull;
      if (job == null) return;
      await tx.update(
        'jobs',
        {
          'value': jsonEncode({...job.json, 'requestedKind': 'regular'}),
        },
        where: 'uid = ? AND id = ?',
        whereArgs: [uid, jobId],
      );
    });
  }

  Future<void> queue(String uid, VisitJob job, List<QueuedPhoto> photos) async {
    await _db.transaction((tx) async {
      var target = job;
      if (job.existingVisit == null && job.newPatient == null) {
        final history = await _readHistory(tx, uid, job.patientId) ?? [];
        final saved = visitForDay(history, job.date);
        final queued = (await _readJobs(tx, uid))
            .where(
              (other) =>
                  other.existingVisit == null &&
                  other.patientId == job.patientId &&
                  other.date == job.date,
            )
            .firstOrNull;
        final existingId = saved?.id ?? queued?.id;
        if (existingId != null) {
          if (photos.isEmpty) throw NurseFailure.alreadyRecorded;
          target = job.attachTo(existingId, provisional: saved == null);
        }
      }
      await tx.insert('jobs', {
        'uid': uid,
        'id': job.id,
        'created': job.createdAt,
        'value': jsonEncode(target.json),
      });
      final batch = tx.batch();
      for (final photo in photos) {
        batch.insert('photos', {
          'uid': uid,
          'job': job.id,
          'id': photo.id,
          'bytes': photo.bytes,
        });
      }
      await batch.commit(noResult: true);
    });
  }

  Future<List<QueuedPhoto>> photos(String uid, String job) async {
    return _readPhotos('photos', 'uid = ? AND job = ?', [uid, job]);
  }

  Future<List<QueuedPhoto>> visitPhotos(
    String uid,
    String patient,
    String visit,
  ) => _readPhotos('visit_photos', 'uid = ? AND patient = ? AND visit = ?', [
    uid,
    patient,
    visit,
  ]);

  Future<List<QueuedPhoto>> _readPhotos(
    String table,
    String where,
    List<String> keys,
  ) async {
    // Read each BLOB separately so an Android CursorWindow never has to hold a full batch of photos.
    final ids = await _db.query(
      table,
      columns: ['id'],
      where: where,
      whereArgs: keys,
    );
    final photos = <QueuedPhoto>[];
    for (final row in ids) {
      final id = row['id'] as String;
      final content = await _db.query(
        table,
        columns: ['bytes'],
        where: '$where AND id = ?',
        whereArgs: [...keys, id],
      );
      if (content.isNotEmpty) {
        photos.add(QueuedPhoto(id, content.single['bytes'] as Uint8List));
      }
    }
    return photos;
  }

  Future<void> saveVisitPhotos(
    String uid,
    String patient,
    String visit,
    List<QueuedPhoto> photos,
  ) async {
    await _db.transaction((tx) async {
      await tx.delete(
        'visit_photos',
        where: 'uid = ? AND patient = ? AND visit = ?',
        whereArgs: [uid, patient, visit],
      );
      await _writeVisitPhotos(tx, uid, patient, visit, photos);
    });
  }

  Future<void> removeVisitPhoto(
    String uid,
    String patient,
    String visit,
    String photo,
  ) async {
    await _db.delete(
      'visit_photos',
      where: 'uid = ? AND patient = ? AND visit = ? AND id = ?',
      whereArgs: [uid, patient, visit, photo],
    );
  }

  Future<void> _writeVisitPhotos(
    DatabaseExecutor db,
    String uid,
    String patient,
    String visit,
    List<QueuedPhoto> photos,
  ) async {
    final batch = db.batch();
    for (final photo in photos) {
      batch.insert('visit_photos', {
        'uid': uid,
        'patient': patient,
        'visit': visit,
        'id': photo.id,
        'bytes': photo.bytes,
      }, conflictAlgorithm: ConflictAlgorithm.replace);
    }
    await batch.commit(noResult: true);
  }

  Future<void> completeJob(
    String uid,
    VisitJob job,
    VisitEntry visit,
    List<QueuedPhoto> photos,
  ) async {
    await _db.transaction((tx) async {
      final history = await _readHistory(tx, uid, job.patientId) ?? [];
      await _writeHistory(tx, uid, job.patientId, [
        for (final saved in history)
          if (saved.id != visit.id) saved,
        visit,
      ]);
      if (visit.date == clinicDay()) {
        await _writeVisitPhotos(tx, uid, job.patientId, visit.id, photos);
      }
      await tx.delete(
        'jobs',
        where: 'uid = ? AND id = ?',
        whereArgs: [uid, job.id],
      );
    });
  }
}
