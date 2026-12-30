import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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
  late final TextEditingController name, age, months, address, job;
  late final ({int years, int months})? initialAge;
  final phoneFields = <TextEditingController>[];
  bool saving = false;
  bool failed = false;

  @override
  void initState() {
    super.initState();
    final profile = widget.profile;
    name = TextEditingController(text: profile?['fullName'] as String?);
    initialAge = profile?['age'] == null && profile?['ageMonths'] == null
        ? null
        : currentAge(profile!, clinicDay());
    final years = initialAge?.years;
    final remainder = initialAge?.months ?? 0;
    age = TextEditingController(
      text: years == 0 && remainder > 0 ? '' : years?.toString(),
    );
    months = TextEditingController(
      text: remainder > 0 ? remainder.toString() : '',
    );
    final rawPhones = profile?['phones'];
    final legacyPhone = profile?['phone'];
    final phones = rawPhones is List
        ? rawPhones
              .whereType<String>()
              .where((phone) => phone != 'N/A')
              .toList()
        : [if (legacyPhone is String && legacyPhone != 'N/A') legacyPhone];
    for (final raw in phones) {
      for (final number in raw.split(RegExp(r'[,،;؛\n]'))) {
        if (number.trim().isNotEmpty) {
          phoneFields.add(
            TextEditingController(text: latinDigits(number.trim())),
          );
        }
      }
    }
    if (phoneFields.isEmpty) phoneFields.add(TextEditingController());
    address = TextEditingController(text: profile?['address'] as String?);
    job = TextEditingController(text: profile?['job'] as String?);
  }

  @override
  void dispose() {
    for (final controller in [
      name,
      age,
      months,
      ...phoneFields,
      address,
      job,
    ]) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> submit() async {
    if (saving || !_form.currentState!.validate()) return;
    final phones = phoneFields
        .map((field) => latinDigits(field.text.trim()))
        .where((number) => number.isNotEmpty)
        .toList();
    final years = int.tryParse(latinDigits(age.text.trim())) ?? 0;
    final ageMonths = int.tryParse(latinDigits(months.text.trim())) ?? 0;
    final values = <String, dynamic>{
      'fullName': name.text.trim(),
      if (initialAge != (years: years, months: ageMonths)) ...{
        'age': years,
        'ageMonths': ageMonths,
        'ageRecordedOn': clinicDay(),
      },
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
              Text(strings.age),
              const SizedBox(height: 6),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: _field(
                      age,
                      strings.years,
                      keyboard: TextInputType.number,
                      validator: (value) =>
                          validateAgePart(value, months.text, 130)
                          ? null
                          : strings.invalidAge,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: _field(
                      months,
                      strings.months,
                      keyboard: TextInputType.number,
                      validator: (value) => validateAgePart(value, age.text, 11)
                          ? null
                          : strings.invalidMonths,
                    ),
                  ),
                ],
              ),
              for (final field in phoneFields)
                Row(
                  key: ObjectKey(field),
                  children: [
                    Expanded(
                      child: _field(
                        field,
                        '${strings.phoneNumbers} ${phoneFields.indexOf(field) + 1}',
                        keyboard: TextInputType.phone,
                      ),
                    ),
                    if (phoneFields.length > 1)
                      IconButton(
                        tooltip: strings.removePhone,
                        icon: const Icon(Icons.remove_circle_outline),
                        onPressed: saving
                            ? null
                            : () {
                                setState(() => phoneFields.remove(field));
                                WidgetsBinding.instance.addPostFrameCallback(
                                  (_) => field.dispose(),
                                );
                              },
                      ),
                  ],
                ),
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: TextButton.icon(
                  onPressed: saving
                      ? null
                      : () => setState(
                          () => phoneFields.add(TextEditingController()),
                        ),
                  icon: const Icon(Icons.add),
                  label: Text(strings.addPhone),
                ),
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
    TextInputType? keyboard,
    String? Function(String?)? validator,
  }) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: TextFormField(
      controller: controller,
      textDirection: keyboard == TextInputType.phone ? TextDirection.ltr : null,
      inputFormatters: [
        clinicDigits,
        if (keyboard == TextInputType.phone)
          FilteringTextInputFormatter.deny(RegExp(r'[,،;؛\n]')),
      ],
      enabled: !saving,
      keyboardType: keyboard,
      textInputAction: TextInputAction.next,
      decoration: InputDecoration(labelText: label),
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
  final String today = clinicDay();
  Timer? _dayTimer;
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
    _dayTimer = Timer.periodic(const Duration(seconds: 20), (_) {
      if (_canRead &&
          today != clinicDay() &&
          !saving &&
          ModalRoute.of(context)?.isCurrent == true) {
        Navigator.of(context).removeRoute(ModalRoute.of(context)!);
      }
    });
    final patient = widget.patient;
    if (patient == null || _uid == null) return;
    loadingHistory = session.online;
    unawaited(_loadCachedHistory(patient.id));
    _historySubscription = session.api.watchVisits(patient.id, today).listen((
      visits,
    ) {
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
        setState(
          () => history = visits.where((visit) => visit.date == today).toList(),
        );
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
    _dayTimer?.cancel();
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
    if (today != clinicDay() || (existing != null && existing.date != today)) {
      setState(() => error = context.text.dayChanged);
      return;
    }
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
        date: today,
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            existing == null ? context.text.queued : context.text.photosQueued,
          ),
        ),
      );
      if (widget.patient == null ||
          (existing == null && photos.isEmpty && Navigator.canPop(context))) {
        // Return to the directory after a photo-free check-in.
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
      final selected = visitForDay(visits, today);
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
              patient == null ? strings.firstVisit : strings.todayVisit,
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
                Text(strings.visitDate(context.visitDateLabel(today))),
                if (selected != null && strings.visitRecorded.isNotEmpty)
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
                  existing || knownOffline
                      ? strings.photos
                      : strings.optionalPhotos,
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
                        : kind == 'free-reexam'
                        ? strings.recordReexam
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
