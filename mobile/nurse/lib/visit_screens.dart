import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:image/image.dart' as image;
import 'package:image_picker/image_picker.dart';
import 'package:uuid/uuid.dart';

import 'clinic_ui.dart';
import 'models.dart';
import 'nurse_session.dart';
import 'visit_photo_gallery.dart';

class PatientFormPage extends StatefulWidget {
  const PatientFormPage({
    super.key,
    required this.session,
    this.patient,
    this.profile,
  });
  final NurseSession session;
  final PatientEntry? patient;
  final Json? profile;

  @override
  State<PatientFormPage> createState() => _PatientFormPageState();
}

class _PatientFormPageState extends State<PatientFormPage> {
  final _form = GlobalKey<FormState>();
  late final TextEditingController name, age, phone, address, job;
  bool saving = false;
  bool failed = false;

  @override
  void initState() {
    super.initState();
    final profile = widget.profile;
    name = TextEditingController(text: profile?['fullName'] as String?);
    age = TextEditingController(text: profile?['age']?.toString());
    final rawPhones = profile?['phones'];
    final legacyPhone = profile?['phone'];
    final phones = rawPhones is List
        ? rawPhones
              .whereType<String>()
              .where((phone) => phone != 'N/A')
              .toList()
        : [if (legacyPhone is String && legacyPhone != 'N/A') legacyPhone];
    phone = TextEditingController(text: phones.join(', '));
    address = TextEditingController(text: profile?['address'] as String?);
    job = TextEditingController(text: profile?['job'] as String?);
  }

  @override
  void dispose() {
    for (final controller in [name, age, phone, address, job]) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> submit() async {
    if (saving || !_form.currentState!.validate()) return;
    final phones = latinDigits(phone.text)
        .split(RegExp(r'[,،;؛\n]'))
        .map((value) => value.trim())
        .where((value) => value.isNotEmpty)
        .toList();
    final values = <String, dynamic>{
      'fullName': name.text.trim(),
      'age': int.parse(latinDigits(age.text.trim())),
      'phones': phones.isEmpty ? ['N/A'] : phones,
      'address': address.text.trim(),
      'job': job.text.trim(),
    };
    if (widget.patient == null) {
      final saved = await Navigator.push<bool>(
        context,
        MaterialPageRoute(
          builder: (_) =>
              VisitPage(session: widget.session, newPatient: values),
        ),
      );
      if (saved == true && mounted) Navigator.pop(context, true);
      return;
    }
    setState(() {
      saving = true;
      failed = false;
    });
    try {
      await widget.session.api.saveProfile(widget.patient!.id, values);
      unawaited(widget.session.sync());
      if (mounted) Navigator.pop(context, true);
    } catch (_) {
      if (mounted) {
        setState(() {
          saving = false;
          failed = true;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = context.text;
    return Scaffold(
      appBar: AppBar(
        title: Text(
          widget.patient == null ? strings.newPatient : strings.patientDetails,
        ),
      ),
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              _field(name, strings.fullName, required: true),
              _field(
                age,
                strings.age,
                keyboard: TextInputType.number,
                validator: (value) {
                  final parsed = int.tryParse(latinDigits(value?.trim() ?? ''));
                  return parsed == null || parsed < 0 || parsed > 130
                      ? strings.invalidAge
                      : null;
                },
              ),
              _field(
                phone,
                strings.phoneNumbers,
                keyboard: TextInputType.phone,
                hint: strings.phoneHint,
              ),
              _field(address, strings.address, required: true),
              _field(job, strings.occupation, required: true),
              if (failed)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Text(
                    strings.profileSaveFailed,
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                    ),
                  ),
                ),
              FilledButton(
                onPressed: saving ? null : submit,
                child: Text(
                  saving
                      ? strings.saving
                      : widget.patient == null
                      ? strings.continueVisit
                      : strings.saveDetails,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _field(
    TextEditingController controller,
    String label, {
    bool required = false,
    String? hint,
    TextInputType? keyboard,
    String? Function(String?)? validator,
  }) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: TextFormField(
      controller: controller,
      enabled: !saving,
      keyboardType: keyboard,
      textInputAction: TextInputAction.next,
      decoration: InputDecoration(labelText: label, helperText: hint),
      validator:
          validator ??
          (value) => required && (value?.trim().isEmpty ?? true)
              ? context.text.requiredField
              : null,
    ),
  );
}

class VisitPage extends StatefulWidget {
  const VisitPage({
    super.key,
    required this.session,
    this.patient,
    this.newPatient,
  }) : assert((patient == null) != (newPatient == null));
  final NurseSession session;
  final PatientEntry? patient;
  final Json? newPatient;

  @override
  State<VisitPage> createState() => _VisitPageState();
}

class _VisitPageState extends State<VisitPage> {
  String? requestedKind;
  final picker = ImagePicker();
  final photos = <QueuedPhoto>[];
  List<VisitEntry> history = [];
  DateTime visitDate = DateTime.now();
  String? chosenVisit;
  String? error;
  late final String? _uid;
  StreamSubscription<List<VisitEntry>>? _historySubscription;
  Timer? _historyTimeout;
  bool _serverHistory = false;
  bool loadingHistory = false;
  bool historyFailed = false;
  bool picking = false;
  bool saving = false;
  bool openingProfile = false;

  NurseSession get session => widget.session;
  bool get _canRead =>
      mounted &&
      _uid != null &&
      session.approved &&
      session.account?.uid == _uid;

  @override
  void initState() {
    super.initState();
    _uid = session.account?.uid;
    final patient = widget.patient;
    if (patient == null || _uid == null) return;
    loadingHistory = session.online;
    unawaited(_loadCachedHistory(patient.id));
    _historySubscription = session.api.watchVisits(patient.id).listen((visits) {
      if (!_canRead) return;
      _historyTimeout?.cancel();
      setState(() {
        _serverHistory = true;
        history = visits;
        loadingHistory = historyFailed = false;
      });
      unawaited(_cacheHistory(patient.id, visits));
    }, onError: (Object _) => _showHistoryError());
    _historyTimeout = Timer(const Duration(seconds: 12), _showHistoryError);
  }

  Future<void> _loadCachedHistory(String patient) async {
    try {
      final visits = await session.store.history(_uid!, patient);
      if (_canRead && !_serverHistory && visits != null) {
        setState(() => history = visits);
      }
    } catch (_) {
      _showHistoryError();
    }
  }

  Future<void> _cacheHistory(String patient, List<VisitEntry> visits) async {
    try {
      await session.store.saveHistory(_uid!, patient, visits);
    } catch (_) {
      // Online visit details are still available if the local cache is full.
    }
  }

  void _showHistoryError() {
    if (!_canRead || _serverHistory) return;
    setState(() {
      loadingHistory = false;
      historyFailed = true;
    });
  }

  @override
  void dispose() {
    _historyTimeout?.cancel();
    unawaited(_historySubscription?.cancel());
    super.dispose();
  }

  Future<void> _editProfile() async {
    final patient = widget.patient!;
    if (openingProfile || saving || !session.online) return;
    setState(() {
      openingProfile = true;
      error = null;
    });
    try {
      final profile = await session.api.profile(patient.id);
      if (!mounted || !_canRead) return;
      if (profile == null) {
        throw StateError('Patient directory entry was deleted.');
      }
      await Navigator.push<bool>(
        context,
        MaterialPageRoute(
          builder: (_) => PatientFormPage(
            session: session,
            patient: patient,
            profile: profile,
          ),
        ),
      );
    } catch (_) {
      if (mounted) setState(() => error = context.text.profileOpenFailed);
    } finally {
      if (mounted) setState(() => openingProfile = false);
    }
  }

  Future<void> _chooseDate() async {
    final today = DateTime.now();
    final selected = await showDatePicker(
      context: context,
      initialDate: visitDate,
      firstDate: DateTime(today.year - 30),
      lastDate: today,
    );
    if (selected != null && mounted) setState(() => visitDate = selected);
  }

  Future<void> _pick(ImageSource source) async {
    if (picking || saving || photos.length >= 8) return;
    setState(() {
      picking = true;
      error = null;
    });
    try {
      final file = await picker.pickImage(
        source: source,
        maxWidth: 1920,
        maxHeight: 1920,
        imageQuality: 90,
      );
      if (file == null) return;
      final bytes = await compute(
        preparePrescriptionPhoto,
        await file.readAsBytes(),
      );
      if (!mounted) return;
      if (bytes == null) {
        setState(() => error = context.text.invalidPhoto);
      } else {
        setState(() => photos.add(QueuedPhoto(const Uuid().v4(), bytes)));
      }
    } catch (_) {
      if (mounted) setState(() => error = context.text.pickerFailed);
    } finally {
      if (mounted) setState(() => picking = false);
    }
  }

  Future<void> _save(
    VisitEntry? existing, {
    required bool provisional,
    required String kind,
  }) async {
    if (saving || picking) return;
    setState(() {
      saving = true;
      error = null;
    });
    try {
      await session.queue(
        patient: widget.patient,
        newPatient: widget.newPatient,
        existingVisit: existing?.id,
        resolveVisitByDate: provisional,
        requestedKind: kind,
        photos: photos,
        date: existing?.date ?? dayString(visitDate),
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            existing == null ? context.text.queued : context.text.photosQueued,
          ),
        ),
      );
      if (widget.patient == null) {
        // Restore the route's pop state before closing the first-visit form.
        setState(() => saving = false);
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) Navigator.pop(context, true);
        });
      } else {
        setState(() {
          photos.clear();
          saving = false;
        });
      }
    } on NurseFailure catch (failure) {
      if (mounted) {
        setState(() {
          saving = false;
          error = context.nurseFailure(failure);
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          saving = false;
          error = context.text.visitSaveFailed;
        });
      }
    }
  }

  String _visitLabel(VisitEntry visit) {
    final time = DateTime.tryParse(visit.createdAt)?.toLocal();
    return [
      context.visitDateLabel(visit.date),
      if (time != null)
        MaterialLocalizations.of(context)
            .formatTimeOfDay(TimeOfDay.fromDateTime(time)),
      if (visit.kind == 'free-reexam') context.text.freeReexam,
    ].join(' · ');
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: session,
    builder: (context, _) {
      final strings = context.text;
      if (!_canRead) {
        return Scaffold(
          appBar: AppBar(title: Text(strings.patientVisits)),
          body: Center(child: Text(strings.accountRequired)),
        );
      }
      final patient = widget.patient;
      final visits = patient == null
          ? <VisitEntry>[]
          : session.withPendingVisits(patient.id, history);
      final today = dayString(visitDate);
      final todayVisit = visitForDay(visits, today);
      final selected =
          visits.where((visit) => visit.id == chosenVisit).firstOrNull ??
          todayVisit;
      final existing = selected != null;
      final provisional =
          selected != null &&
          session.pending.any(
            (job) => job.id == selected.id && job.existingVisit == null,
          );
      final knownOffline =
          !existing && !_serverHistory && patient?.lastVisit == today;
      final eligible = patient?.reExam?.available(today) ?? false;
      final kind = eligible ? requestedKind : 'regular';
      final busy = saving || picking;
      return PopScope(
        canPop: !saving,
        child: Scaffold(
          appBar: AppBar(
            title: Text(
              patient == null ? strings.firstVisit : strings.patientVisits,
            ),
            actions: [
              if (patient != null)
                IconButton(
                  tooltip: strings.patientDetails,
                  icon: const Icon(Icons.badge_outlined),
                  onPressed:
                      session.online &&
                          !openingProfile &&
                          !busy &&
                          !session.pending.any(
                            (job) =>
                                job.patientId == patient.id &&
                                job.newPatient != null,
                          )
                      ? _editProfile
                      : null,
                ),
            ],
          ),
          body: SafeArea(
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text(
                  patient?.name ?? widget.newPatient!['fullName'] as String,
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                const SizedBox(height: 8),
                if (patient == null)
                  Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: TextButton.icon(
                      onPressed: busy ? null : _chooseDate,
                      icon: const Icon(Icons.calendar_today),
                      label: Text(context.visitDateLabel(today)),
                    ),
                  )
                else
                  Text(
                    strings.visitDate(
                      context.visitDateLabel(selected?.date ?? today),
                    ),
                  ),
                if (todayVisit != null &&
                    selected?.date == today &&
                    strings.visitRecorded.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(strings.visitRecorded),
                  ),
                if (knownOffline)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(strings.visitKnownOffline),
                  ),
                if (!existing && !knownOffline)
                  Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(strings.visitType),
                        Wrap(
                          spacing: 8,
                          children: [
                            ChoiceChip(
                              label: Text(strings.regularVisit),
                              selected: kind == 'regular',
                              onSelected: busy || !eligible
                                  ? null
                                  : (_) => setState(
                                      () => requestedKind = 'regular',
                                    ),
                            ),
                            if (eligible)
                              ChoiceChip(
                                label: Text(strings.reexamVisit),
                                selected: kind == 'free-reexam',
                                onSelected: busy
                                    ? null
                                    : (_) => setState(
                                        () => requestedKind = 'free-reexam',
                                      ),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                if (selected != null)
                  Text(
                    selected.kind == 'free-reexam'
                        ? strings.reexamVisit
                        : strings.regularVisit,
                  ),
                if (loadingHistory || openingProfile)
                  const LinearProgressIndicator(),
                if (visits.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 16),
                    child: InputDecorator(
                      decoration: InputDecoration(
                        labelText: strings.selectVisit,
                      ),
                      child: DropdownButtonHideUnderline(
                        child: DropdownButton<String>(
                          value: selected?.id ?? '',
                          isExpanded: true,
                          onChanged: busy
                              ? null
                              : (value) => setState(() => chosenVisit = value),
                          items: [
                            if (todayVisit == null)
                              DropdownMenuItem(
                                value: '',
                                child: Text(strings.newVisit),
                              ),
                            for (final visit in visits)
                              DropdownMenuItem(
                                value: visit.id,
                                child: Text(
                                  _visitLabel(visit),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                  ),
                if (patient != null &&
                    !loadingHistory &&
                    !_serverHistory &&
                    visits.isEmpty &&
                    !knownOffline &&
                    (!session.online || historyFailed))
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(
                      session.online
                          ? strings.historyLoadFailed
                          : strings.historyOffline,
                    ),
                  ),
                const SizedBox(height: 22),
                Text(
                  strings.photos,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                if (patient != null && selected != null)
                  VisitPhotoGallery(
                    key: ValueKey((patient.id, selected.id, provisional)),
                    session: session,
                    patientId: patient.id,
                    visit: selected,
                    provisional: provisional,
                  ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    OutlinedButton.icon(
                      onPressed: busy || photos.length >= 8
                          ? null
                          : () => _pick(ImageSource.camera),
                      icon: const Icon(Icons.photo_camera_outlined),
                      label: Text(strings.camera),
                    ),
                    OutlinedButton.icon(
                      onPressed: busy || photos.length >= 8
                          ? null
                          : () => _pick(ImageSource.gallery),
                      icon: const Icon(Icons.photo_library_outlined),
                      label: Text(strings.gallery),
                    ),
                  ],
                ),
                if (photos.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 12),
                    child: Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final photo in photos)
                          Stack(
                            children: [
                              PrescriptionThumbnail(photo: photo),
                              PositionedDirectional(
                                top: 0,
                                end: 0,
                                child: IconButton.filledTonal(
                                  tooltip: strings.removePhoto,
                                  onPressed: busy
                                      ? null
                                      : () => setState(
                                          () => photos.remove(photo),
                                        ),
                                  icon: const Icon(Icons.close, size: 18),
                                ),
                              ),
                            ],
                          ),
                      ],
                    ),
                  ),
                if (error != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: Text(
                      error!,
                      style: TextStyle(
                        color: Theme.of(context).colorScheme.error,
                      ),
                    ),
                  ),
                const SizedBox(height: 20),
                FilledButton(
                  onPressed:
                      busy ||
                          ((existing || knownOffline)
                              ? photos.isEmpty
                              : kind == null)
                      ? null
                      : () => _save(
                          selected,
                          provisional: provisional,
                          kind: kind ?? 'regular',
                        ),
                  child: Text(
                    saving
                        ? strings.saving
                        : existing || knownOffline
                        ? strings.savePhotos
                        : strings.recordVisit,
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    },
  );
}

Uint8List? preparePrescriptionPhoto(Uint8List bytes) {
  final decoded = image.decodeImage(bytes);
  if (decoded == null) return null;
  var photo = image.bakeOrientation(decoded);
  for (final size in [1920, 1440, 1100]) {
    if (photo.width > size || photo.height > size) {
      photo = image.copyResize(
        photo,
        width: photo.width >= photo.height ? size : null,
        height: photo.height > photo.width ? size : null,
      );
    }
    final jpeg = image.encodeJpg(photo, quality: 83);
    if (jpeg.length <= 900000) return jpeg;
  }
  return null;
}
