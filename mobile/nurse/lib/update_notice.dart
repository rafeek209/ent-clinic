import 'package:flutter/material.dart';

import 'app_update.dart';
import 'clinic_ui.dart';

class UpdateNotice extends StatelessWidget {
  const UpdateNotice({super.key, required this.updates});
  final NurseUpdates updates;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: updates,
    builder: (context, _) {
      final release = updates.release;
      if (release == null) return const SizedBox.shrink();
      final strings = context.text;
      final state = updates.state;
      final subtitle = switch (state) {
        UpdateState.available => null,
        UpdateState.downloading => strings.updateProgress(updates.progress),
        UpdateState.ready => strings.updateReady,
        UpdateState.opening => strings.updateOpeningInstaller,
        UpdateState.permission => strings.updatePermission,
        UpdateState.downloadError => strings.downloadFailed,
        UpdateState.installError => strings.updateInstallFailed,
      };
      final (label, VoidCallback? action) = switch (state) {
        UpdateState.available => (strings.download, updates.download),
        UpdateState.ready ||
        UpdateState.installError => (strings.updateInstall, updates.install),
        UpdateState.permission => (
          strings.updateAllowInstall,
          updates.allowInstallation,
        ),
        UpdateState.downloadError => (strings.retry, updates.download),
        _ => ('', null),
      };
      return Card(
        margin: const EdgeInsets.only(bottom: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ListTile(
              leading: const Icon(Icons.system_update_outlined),
              title: Text(strings.updateAvailable(release.version)),
              subtitle: subtitle == null ? null : Text(subtitle),
            ),
            if (state == UpdateState.downloading)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                child: LinearProgressIndicator(value: updates.progress / 100),
              ),
            if (action != null)
              Align(
                alignment: AlignmentDirectional.centerEnd,
                child: Padding(
                  padding: const EdgeInsetsDirectional.only(end: 8),
                  child: TextButton(onPressed: action, child: Text(label)),
                ),
              ),
          ],
        ),
      );
    },
  );
}
