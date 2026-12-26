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
      version: 1,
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
      },
    );
    return OfflineStore._(db);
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
    final rows = await _db.query(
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
    await _db.insert('history', {
      'uid': uid,
      'patient': patient,
      'value': jsonEncode(visits.map((visit) => visit.json).toList()),
    }, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<void> clearCachedPatients(String uid) async {
    await _db.transaction((tx) async {
      await tx.delete('directory', where: 'uid = ?', whereArgs: [uid]);
      await tx.delete('history', where: 'uid = ?', whereArgs: [uid]);
    });
  }

  Future<List<VisitJob>> jobs(String uid) async {
    final rows = await _db.query(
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

  Future<void> queue(String uid, VisitJob job, List<QueuedPhoto> photos) async {
    await _db.transaction((tx) async {
      await tx.insert('jobs', {
        'uid': uid,
        'id': job.id,
        'created': job.createdAt,
        'value': jsonEncode(job.json),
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
    // Read each BLOB separately so an Android CursorWindow never has to hold a full batch of photos.
    final ids = await _db.query(
      'photos',
      columns: ['id'],
      where: 'uid = ? AND job = ?',
      whereArgs: [uid, job],
    );
    final photos = <QueuedPhoto>[];
    for (final row in ids) {
      final id = row['id'] as String;
      final content = await _db.query(
        'photos',
        columns: ['bytes'],
        where: 'uid = ? AND job = ? AND id = ?',
        whereArgs: [uid, job, id],
      );
      if (content.isNotEmpty) {
        photos.add(QueuedPhoto(id, content.single['bytes'] as Uint8List));
      }
    }
    return photos;
  }

  Future<void> removeJob(String uid, String job) async {
    await _db.delete(
      'jobs',
      where: 'uid = ? AND id = ?',
      whereArgs: [uid, job],
    );
  }
}
