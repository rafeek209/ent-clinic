import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';

class NurseRelease {
  const NurseRelease(this.version, this.download);
  final String version;
  final Uri download;

  static const _releases =
      'https://api.github.com/repos/rafeek209/ent-clinic/releases?per_page=20';
  static final _versionPattern = RegExp(r'^nurse-v(\d+\.\d+\.\d+)$');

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
    if (response.statusCode != 200) return null;
    NurseRelease? newest;
    for (final item
        in (jsonDecode(response.body) as List).cast<Map<String, dynamic>>()) {
      if (item['draft'] == true || item['prerelease'] == true) continue;
      final version = _versionPattern
          .firstMatch(item['tag_name'] as String? ?? '')
          ?.group(1);
      if (version == null || compareVersions(version, installed) <= 0) continue;
      for (final asset in (item['assets'] as List? ?? [])) {
        if (asset['name'] != 'Fady-Clinic-$version.apk') continue;
        final url = Uri.tryParse(
          asset['browser_download_url'] as String? ?? '',
        );
        if (url == null ||
            url.scheme != 'https' ||
            url.host != 'github.com' ||
            !url.path.startsWith('/rafeek209/ent-clinic/releases/download/')) {
          continue;
        }
        if (newest == null || compareVersions(version, newest.version) > 0) {
          newest = NurseRelease(version, url);
        }
      }
    }
    return newest;
  }
}
