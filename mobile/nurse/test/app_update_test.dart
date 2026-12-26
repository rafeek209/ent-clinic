import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:nurse/app_update.dart';

const _version = '2.2.0';
const _tag = 'nurse-v$_version';
const _asset = 'Fady-Clinic-$_version.apk';
const _url =
    'https://github.com/rafeek209/ent-clinic/releases/download/$_tag/$_asset';

void main() {
  final bytes = [0x50, 0x4b, 0x03, 0x04, 0x01];
  final digest = sha256.convert(bytes).toString();
  final release = NurseRelease(_version, Uri.parse(_url), bytes.length, digest);

  test(
    'selects only a newer official APK with published integrity metadata',
    () {
      final asset = {
        'name': _asset,
        'browser_download_url': _url,
        'size': bytes.length,
        'digest': 'sha256:$digest',
        'state': 'uploaded',
      };
      final response = {
        'tag_name': _tag,
        'draft': false,
        'prerelease': false,
        'assets': [asset],
      };
      final next = NurseRelease.fromFeed([response], '2.1.0');
      expect(next?.download, release.download);
      expect(next?.size, release.size);
      expect(next?.digest, release.digest);
      expect(NurseRelease.fromFeed([response], _version), isNull);
      final wrong = {
        ...asset,
        'browser_download_url': _url.replaceFirst('rafeek209', 'elsewhere'),
      };
      expect(
        NurseRelease.fromFeed([
          {
            ...response,
            'assets': [wrong],
          },
        ], '2.1.0'),
        isNull,
      );
      expect(
        NurseRelease.fromFeed([
          {...response, 'draft': true},
        ], '2.1.0'),
        isNull,
      );
    },
  );

  test(
    'streams an APK into a verified local file and reuses it on retry',
    () async {
      final directory = await Directory.systemTemp.createTemp('clinic-update-');
      addTearDown(() => directory.delete(recursive: true));
      final destination = File('${directory.path}/$_asset');
      final progress = <int>[];
      var requests = 0;
      final client = MockClient.streaming((request, _) async {
        requests++;
        expect(request.url, release.download);
        return http.StreamedResponse(
          Stream.fromIterable([bytes.take(2).toList(), bytes.skip(2).toList()]),
          200,
        );
      });
      addTearDown(client.close);

      await stageRelease(release, destination, client, progress.add);
      expect(await destination.readAsBytes(), bytes);
      expect(progress, [2, bytes.length]);
      expect(await File('${destination.path}.part').exists(), isFalse);

      await stageRelease(release, destination, client, (_) {});
      expect(requests, 1);
    },
  );

  test('rejects a corrupt APK and removes the partial download', () async {
    final directory = await Directory.systemTemp.createTemp('clinic-update-');
    addTearDown(() => directory.delete(recursive: true));
    final destination = File('${directory.path}/$_asset');
    final client = MockClient(
      (_) async => http.Response.bytes([0, ...bytes.skip(1)], 200),
    );
    addTearDown(client.close);

    await expectLater(
      stageRelease(release, destination, client, (_) {}),
      throwsFormatException,
    );
    expect(await destination.exists(), isFalse);
    expect(await File('${destination.path}.part').exists(), isFalse);
  });

  testWidgets(
    'returns from Android settings and opens the installer for the same APK',
    (tester) async {
      const channel = MethodChannel('fady_clinic/updates');
      final messenger = tester.binding.defaultBinaryMessenger;
      final calls = <String>[];
      final updates = NurseUpdates()..offer(release);
      addTearDown(updates.dispose);
      var allowed = false;

      messenger.setMockMethodCallHandler(channel, (call) async {
        calls.add(call.method);
        if (call.method == 'installUpdate') {
          expect(call.arguments, release.version);
          return allowed ? 'opened' : 'permission';
        }
        expect(call.method, 'allowInstallUpdates');
        allowed = true;
        return true;
      });
      addTearDown(() => messenger.setMockMethodCallHandler(channel, null));

      await updates.install();
      expect(updates.state, UpdateState.permission);
      await updates.allowInstallation();
      await updates.onResume();
      expect(updates.state, UpdateState.ready);
      expect(calls, ['installUpdate', 'allowInstallUpdates', 'installUpdate']);
    },
  );
}
