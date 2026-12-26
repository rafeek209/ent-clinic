import 'dart:async';

import 'package:flutter/material.dart';

import 'clinic_ui.dart';
import 'models.dart';
import 'nurse_session.dart';

class VisitPhotoGallery extends StatefulWidget {
  const VisitPhotoGallery({
    super.key,
    required this.session,
    required this.patientId,
    required this.visit,
    required this.provisional,
  });

  final NurseSession session;
  final String patientId;
  final VisitEntry visit;
  final bool provisional;

  @override
  State<VisitPhotoGallery> createState() => _VisitPhotoGalleryState();
}

class _VisitPhotoGalleryState extends State<VisitPhotoGallery> {
  late final String? _uid;
  StreamSubscription<List<QueuedPhoto>>? _photos;
  Timer? _loadTimeout;
  List<QueuedPhoto> _uploaded = [];
  List<QueuedPhoto> _queued = [];
  List<String>? _pendingIds;
  bool _loadedFromServer = false;
  bool _failed = false;
  String? _deletingPhoto;
  int _cacheRequest = 0;
  int _serverVersion = 0;

  NurseSession get _session => widget.session;
  bool get _canRead =>
      mounted &&
      _uid != null &&
      _session.approved &&
      _session.account?.uid == _uid;

  @override
  void initState() {
    super.initState();
    _uid = _session.account?.uid;
    _session.addListener(_reloadLocal);
    _reloadLocal();
    if (!widget.provisional) _watchPhotos();
  }

  Future<void> _deleteUploadedPhoto(String photoId) async {
    if (!_canRead || _deletingPhoto != null) return;
    final strings = context.text;
    if (!_session.online) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(strings.photoDeleteOffline)));
      return;
    }
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(strings.deletePhotoQuestion),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: Text(MaterialLocalizations.of(dialog).cancelButtonLabel),
          ),
          TextButton(
            onPressed: () => Navigator.pop(dialog, true),
            style: TextButton.styleFrom(
              foregroundColor: Theme.of(dialog).colorScheme.error,
            ),
            child: Text(strings.deletePhoto),
          ),
        ],
      ),
    );
    if (confirmed != true || !_canRead || _deletingPhoto != null) return;
    setState(() => _deletingPhoto = photoId);
    final patientId = widget.patientId;
    final visitId = widget.visit.id;
    try {
      await _session.api.deleteVisitPhoto(patientId, visitId, photoId);
      if (_canRead) {
        setState(() {
          _serverVersion++;
          _uploaded = _uploaded.where((photo) => photo.id != photoId).toList();
        });
      }
      try {
        await _session.store.removeVisitPhoto(
          _uid!,
          patientId,
          visitId,
          photoId,
        );
      } catch (_) {
        // The next server snapshot also replaces the offline copy of this visit's gallery.
      }
    } catch (_) {
      if (mounted && _canRead) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(strings.photoDeleteFailed)));
      }
    } finally {
      if (mounted) setState(() => _deletingPhoto = null);
    }
  }

  void _watchPhotos() {
    unawaited(_photos?.cancel());
    _loadTimeout?.cancel();
    _photos = _session.api
        .watchPhotos(widget.patientId, widget.visit.id)
        .listen((photos) {
          if (!_canRead) return;
          _loadTimeout?.cancel();
          setState(() {
            _serverVersion++;
            _loadedFromServer = true;
            _failed = false;
            _uploaded = photos;
          });
          unawaited(_cachePhotos(photos));
        }, onError: (Object _) => _showError());
    _loadTimeout = Timer(const Duration(seconds: 12), () {
      if (!_loadedFromServer && _session.online) _showError();
    });
  }

  void _showError() {
    if (_canRead) setState(() => _failed = true);
  }

  Future<void> _cachePhotos(List<QueuedPhoto> photos) async {
    try {
      await _session.store.saveVisitPhotos(
        _uid!,
        widget.patientId,
        widget.visit.id,
        photos,
      );
    } catch (_) {
      // Keep showing the current visit's photos if the phone cannot cache them.
    }
  }

  void _reloadLocal() {
    if (!_canRead) return;
    final visit = widget.visit;
    final ids = [
      for (final job in _session.pending)
        if (job.patientId == widget.patientId &&
            (job.id == visit.id ||
                job.existingVisit == visit.id ||
                (job.date == visit.date &&
                    (job.existingVisit == null || job.resolveVisitByDate))))
          job.id,
    ];
    if (_pendingIds?.join(',') == ids.join(',')) return;
    _pendingIds = ids;
    unawaited(_readLocal(ids));
  }

  Future<void> _readLocal(List<String> ids) async {
    final request = ++_cacheRequest;
    final serverVersion = _serverVersion;
    try {
      final uploaded = widget.provisional
          ? <QueuedPhoto>[]
          : await _session.store.visitPhotos(
              _uid!,
              widget.patientId,
              widget.visit.id,
            );
      final queued = [
        for (final id in ids) ...await _session.store.photos(_uid!, id),
      ];
      if (!_canRead || request != _cacheRequest) return;
      setState(() {
        if (serverVersion == _serverVersion) _uploaded = uploaded;
        _queued = queued;
      });
    } catch (_) {
      _showError();
    }
  }

  @override
  void dispose() {
    _session.removeListener(_reloadLocal);
    _loadTimeout?.cancel();
    unawaited(_photos?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final strings = context.text;
    final uploadedIds = _uploaded.map((photo) => photo.id).toSet();
    final queuedIds = _queued.map((photo) => photo.id).toSet();
    final queued = _queued.where((photo) => !uploadedIds.contains(photo.id));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (_uploaded.isNotEmpty || queued.isNotEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Wrap(
              spacing: 12,
              runSpacing: 12,
              children: [
                for (final photo in _uploaded)
                  _PhotoTile(
                    photo: photo,
                    status: strings.uploadedPhoto,
                    deleting: _deletingPhoto == photo.id,
                    onDelete:
                        _deletingPhoto == null && !queuedIds.contains(photo.id)
                        ? () => _deleteUploadedPhoto(photo.id)
                        : null,
                  ),
                for (final photo in queued)
                  _PhotoTile(photo: photo, status: strings.pendingPhoto),
              ],
            ),
          )
        else if (_loadedFromServer)
          Text(strings.noPhotos),
        if (!_session.online && !_loadedFromServer && !widget.provisional)
          Text(strings.photoUnavailableOffline)
        else if (_failed && !widget.provisional)
          Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text(strings.photoLoadFailed),
              TextButton(
                onPressed: () {
                  setState(() => _failed = false);
                  _watchPhotos();
                },
                child: Text(strings.retry),
              ),
            ],
          )
        else if (!_loadedFromServer && !widget.provisional)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 8),
            child: LinearProgressIndicator(),
          ),
      ],
    );
  }
}

class _PhotoTile extends StatelessWidget {
  const _PhotoTile({
    required this.photo,
    required this.status,
    this.onDelete,
    this.deleting = false,
  });
  final QueuedPhoto photo;
  final String status;
  final VoidCallback? onDelete;
  final bool deleting;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 104,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Stack(
          children: [
            PrescriptionThumbnail(photo: photo),
            if (onDelete != null || deleting)
              PositionedDirectional(
                top: 0,
                end: 0,
                child: IconButton.filledTonal(
                  tooltip: context.text.deletePhoto,
                  onPressed: onDelete,
                  icon: deleting
                      ? const SizedBox.square(
                          dimension: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.delete_outline, size: 18),
                ),
              ),
          ],
        ),
        const SizedBox(height: 4),
        Text(status, style: Theme.of(context).textTheme.bodySmall),
      ],
    ),
  );
}

class PrescriptionThumbnail extends StatelessWidget {
  const PrescriptionThumbnail({super.key, required this.photo});
  final QueuedPhoto photo;

  @override
  Widget build(BuildContext context) {
    final title = context.text.openPhoto;
    return Semantics(
      button: true,
      label: title,
      child: GestureDetector(
        onTap: () => showDialog<void>(
          context: context,
          builder: (context) => Dialog.fullscreen(
            child: Scaffold(
              appBar: AppBar(title: Text(context.text.photos)),
              body: SafeArea(
                child: Center(
                  child: InteractiveViewer(
                    maxScale: 5,
                    child: Image.memory(
                      photo.bytes,
                      fit: BoxFit.contain,
                      semanticLabel: title,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: Image.memory(
            photo.bytes,
            width: 104,
            height: 104,
            cacheWidth: 208,
            fit: BoxFit.cover,
            excludeFromSemantics: true,
          ),
        ),
      ),
    );
  }
}
