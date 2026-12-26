import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';

class NurseRelease {
  const NurseRelease(this.version, this.download, this.size, this.digest);
  final String version;
  final Uri download;
  final int size;
  final String digest;

  static const _repo = 'rafeek209/ent-clinic';
  static const _releases =
      'https://api.github.com/repos/$_repo/releases?per_page=20';
  static final _versionPattern = RegExp(r'^nurse-v(\d+\.\d+\.\d+)$');
  static final _digestPattern = RegExp(r'^sha256:([a-f0-9]{64})$');

  static int compareVersions(String first, String second) {
    final a = first.split('.');
    final b = second.split('.');
    for (var i = 0; i < 3; i++) {
      final x = i < a.length ? int.tryParse(a[i]) ?? 0 : 0;
      final y = i < b.length ? int.tryParse(b[i]) ?? 0 : 0;
      if (x != y) return x.compareTo(y);
    }
    return 0;
  }

  static Future<NurseRelease?> check() async {
    final installed = (await PackageInfo.fromPlatform()).version;
    final response = await http
        .get(Uri.parse(_releases))
        .timeout(const Duration(seconds: 8));
    if (response.statusCode != 200) {
      throw const HttpException('Could not read the clinic release feed.');
    }
    return fromFeed(jsonDecode(response.body) as List, installed);
  }

  static NurseRelease? fromFeed(List<dynamic> releases, String installed) {
    NurseRelease? newest;
    for (final item in releases.whereType<Map<String, dynamic>>()) {
      if (item['draft'] == true || item['prerelease'] == true) continue;
      final tag = item['tag_name'];
      final version = tag is String
          ? _versionPattern.firstMatch(tag)?.group(1)
          : null;
      if (version == null ||
          compareVersions(version, installed) <= 0 ||
          (newest != null && compareVersions(version, newest.version) <= 0)) {
        continue;
      }
      final file = 'Fady-Clinic-$version.apk';
      final expectedUrl =
          'https://github.com/$_repo/releases/download/$tag/$file';
      final assets = item['assets'];
      if (assets is! List) continue;
      for (final asset in assets.whereType<Map<String, dynamic>>()) {
        if (asset['name'] != file ||
            asset['browser_download_url'] != expectedUrl ||
            asset['state'] != 'uploaded') {
          continue;
        }
        final published = asset['digest'];
        final digest = published is String
            ? _digestPattern.firstMatch(published)?.group(1)
            : null;
        final size = asset['size'];
        if (size is int && size > 0 && digest != null) {
          newest = NurseRelease(version, Uri.parse(expectedUrl), size, digest);
          break;
        }
      }
    }
    return newest;
  }
}

Future<bool> _verified(File apk, NurseRelease release) async =>
    await apk.exists() &&
    await apk.length() == release.size &&
    (await sha256.bind(apk.openRead()).first).toString() == release.digest;

/// Save the release to a temporary file and expose it to the installer only after verification.
Future<void> stageRelease(
  NurseRelease release,
  File destination,
  http.Client client,
  void Function(int received) onProgress,
) async {
  if (await _verified(destination, release)) {
    onProgress(release.size);
    return;
  }
  await destination.parent.create(recursive: true);
  final partial = File('${destination.path}.part');
  try {
    final request = http.Request('GET', release.download)
      ..headers['Accept-Encoding'] = 'identity';
    final response = await client
        .send(request)
        .timeout(const Duration(seconds: 20));
    if (response.statusCode != HttpStatus.ok) {
      throw HttpException('Update server returned ${response.statusCode}.');
    }
    final out = await partial.open(mode: FileMode.write);
    var received = 0;
    try {
      await for (final chunk in response.stream.timeout(
        const Duration(seconds: 45),
      )) {
        received += chunk.length;
        if (received > release.size) {
          throw const FormatException('Update exceeds its published size.');
        }
        await out.writeFrom(chunk);
        onProgress(received);
      }
    } finally {
      await out.close();
    }
    if (!await _verified(partial, release)) {
      throw const FormatException('Update did not match the published file.');
    }
    await partial.rename(destination.path);
  } finally {
    if (await partial.exists()) await partial.delete();
  }
}

enum UpdateState {
  available,
  downloading,
  ready,
  opening,
  permission,
  downloadError,
  installError,
}

class NurseUpdates extends ChangeNotifier {
  static const _android = MethodChannel('fady_clinic/updates');
  NurseRelease? release;
  UpdateState state = UpdateState.available;
  int progress = 0;
  bool foreground = true;
  bool _returningFromSettings = false;
  bool _disposed = false;
  http.Client? _transfer;

  void offer(NurseRelease? latest) {
    if (state != UpdateState.available &&
        (latest == null ||
            state == UpdateState.downloading ||
            state == UpdateState.opening ||
            _returningFromSettings)) {
      return;
    }
    if (release?.version == latest?.version &&
        release?.digest == latest?.digest) {
      return;
    }
    release = latest;
    _setState(UpdateState.available);
  }

  Future<void> download() async {
    final current = release;
    if (current == null ||
        state == UpdateState.downloading ||
        state == UpdateState.opening) {
      return;
    }
    progress = 0;
    _setState(UpdateState.downloading);
    final client = http.Client();
    _transfer = client;
    try {
      final path = await _android.invokeMethod<String>(
        'updateFile',
        current.version,
      );
      if (path == null) throw StateError('Update path is unavailable.');
      final destination = File(path);
      await stageRelease(current, destination, client, (bytes) {
        // Keep the last percent for verifying and staging the completed APK.
        final percent = (bytes * 99) ~/ current.size;
        if (percent != progress && !_disposed) {
          progress = percent;
          notifyListeners();
        }
      });
      _setState(UpdateState.ready);
      if (foreground && !_disposed) await install();
    } catch (_) {
      _setState(UpdateState.downloadError);
    } finally {
      client.close();
      _transfer = null;
    }
  }

  Future<void> install() async {
    final current = release;
    if (current == null || _disposed || state == UpdateState.opening) return;
    _setState(UpdateState.opening);
    try {
      final result = await _android.invokeMethod<String>(
        'installUpdate',
        current.version,
      );
      _setState(switch (result) {
        'opened' => UpdateState.ready,
        'permission' => UpdateState.permission,
        'invalid' || 'missing' => UpdateState.downloadError,
        _ => UpdateState.installError,
      });
    } catch (_) {
      _setState(UpdateState.installError);
    }
  }

  Future<void> allowInstallation() async {
    if (_returningFromSettings || _disposed) return;
    _returningFromSettings = true;
    try {
      if (await _android.invokeMethod<bool>('allowInstallUpdates') != true) {
        _returningFromSettings = false;
        await install();
      }
    } catch (_) {
      _returningFromSettings = false;
      _setState(UpdateState.installError);
    }
  }

  Future<void> onResume() async {
    if (!_returningFromSettings) return;
    _returningFromSettings = false;
    await install();
  }

  void _setState(UpdateState next) {
    if (_disposed) return;
    state = next;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _transfer?.close();
    super.dispose();
  }
}
