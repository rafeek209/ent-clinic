import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:image/image.dart' as image;
import 'package:image_picker/image_picker.dart';
import 'package:uuid/uuid.dart';

import 'models.dart';
import 'nurse_session.dart';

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
  String? error;

  @override
  void initState() {
    super.initState();
    final profile = widget.profile;
    name = TextEditingController(text: profile?['fullName'] as String?);
    age = TextEditingController(text: profile?['age']?.toString());
    final phones = widget.patient?.phones ?? [];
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
    final phones = phone.text
        .split(RegExp(r'[,;\n]'))
        .map((value) => value.trim())
        .where((value) => value.isNotEmpty)
        .toList();
    final values = <String, dynamic>{
      'fullName': name.text.trim(),
      'age': int.parse(age.text.trim()),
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
      error = null;
    });
    try {
      await widget.session.api.saveProfile(widget.patient!.id, values);
      unawaited(widget.session.sync());
      if (mounted) Navigator.pop(context, true);
    } catch (_) {
      if (mounted) {
        setState(() {
          saving = false;
          error = 'Could not save the profile. Try again when connected.';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(widget.patient == null ? 'New patient' : 'Patient details'),
    ),
    body: SafeArea(
      child: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            _field(name, 'Full name', required: true),
            _field(
              age,
              'Age',
              keyboard: TextInputType.number,
              validator: (value) {
                final parsed = int.tryParse(value?.trim() ?? '');
                return parsed == null || parsed < 0 || parsed > 130
                    ? 'Enter a valid age.'
                    : null;
              },
            ),
            _field(
              phone,
              'Phone numbers',
              keyboard: TextInputType.phone,
              hint: 'Separate numbers with a comma',
            ),
            _field(address, 'Address', required: true),
            _field(job, 'Occupation', required: true),
            if (error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text(
                  error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            FilledButton(
              onPressed: saving ? null : submit,
              child: Text(
                saving
                    ? 'Saving…'
                    : widget.patient == null
                    ? 'Continue to first visit'
                    : 'Save details',
              ),
            ),
          ],
        ),
      ),
    ),
  );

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
              ? 'Enter ${label.toLowerCase()}.'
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
  final picker = ImagePicker();
  final photos = <QueuedPhoto>[];
  List<VisitEntry> history = [];
  DateTime visitDate = DateTime.now();
  String existing = '';
  String? error;
  bool loadingHistory = false;
  bool picking = false;
  bool saving = false;
  bool openingProfile = false;

  @override
  void initState() {
    super.initState();
    if (widget.patient != null) unawaited(_loadHistory());
  }

  Future<void> _loadHistory() async {
    final uid = widget.session.account?.uid;
    final patient = widget.patient;
    if (!mounted || uid == null || patient == null) return;
    setState(() => loadingHistory = true);
    try {
      final cached = await widget.session.store.history(uid, patient.id);
      if (cached != null && mounted) setState(() => history = cached);
      if (!widget.session.online) return;
      final loaded = await widget.session.api.visits(patient.id);
      if (widget.session.account?.uid != uid) return;
      await widget.session.store.saveHistory(uid, patient.id, loaded);
      if (mounted) setState(() => history = loaded);
    } catch (_) {
      // Continue to offer check-in even when previous visit dates cannot be fetched.
    } finally {
      if (mounted) setState(() => loadingHistory = false);
    }
  }

  Future<void> _editProfile() async {
    final patient = widget.patient!;
    if (openingProfile || saving || !widget.session.online || patient.pending) {
      return;
    }
    setState(() {
      openingProfile = true;
      error = null;
    });
    try {
      final profile = await widget.session.api.profile(patient.id);
      if (!mounted) return;
      if (profile == null) {
        throw StateError('This patient is no longer in the directory.');
      }
      await Navigator.push<bool>(
        context,
        MaterialPageRoute(
          builder: (_) => PatientFormPage(
            session: widget.session,
            patient: patient,
            profile: profile,
          ),
        ),
      );
    } catch (_) {
      if (mounted) setState(() => error = 'Could not open patient details.');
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
      if (bytes == null) {
        throw StateError('Could not prepare this photo. Use a JPEG or PNG.');
      }
      if (mounted) {
        setState(() => photos.add(QueuedPhoto(const Uuid().v4(), bytes)));
      }
    } catch (reason) {
      if (mounted) {
        setState(
          () => error = reason is StateError
              ? reason.message
              : 'Could not open the camera or photo picker.',
        );
      }
    } finally {
      if (mounted) setState(() => picking = false);
    }
  }

  Future<void> _save() async {
    if (saving || picking) return;
    setState(() {
      saving = true;
      error = null;
    });
    try {
      await widget.session.queue(
        patient: widget.patient,
        newPatient: widget.newPatient,
        existingVisit: existing.isEmpty ? null : existing,
        photos: photos,
        date: dayString(visitDate),
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            widget.session.online
                ? 'Saved to the sync queue.'
                : 'Saved on this device. It will sync when online.',
          ),
        ),
      );
      Navigator.pop(context, true);
    } catch (reason) {
      if (mounted) {
        setState(() {
          saving = false;
          error = reason is StateError
              ? reason.message
              : 'Could not save this visit on the device.';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final patient = widget.patient;
    final dates = patient == null
        ? <VisitEntry>[]
        : widget.session.withPendingVisits(patient.id, history);
    final busy = saving || picking;
    return PopScope(
      canPop: !saving,
      child: Scaffold(
        appBar: AppBar(
          title: Text(patient == null ? 'First visit' : 'Check in'),
          actions: [
            if (patient != null)
              IconButton(
                tooltip: 'Patient details',
                icon: const Icon(Icons.badge_outlined),
                onPressed:
                    widget.session.online &&
                        !patient.pending &&
                        !openingProfile &&
                        !busy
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
                textDirection: TextDirection.ltr,
              ),
              const SizedBox(height: 6),
              if (patient == null)
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton.icon(
                    onPressed: busy ? null : _chooseDate,
                    icon: const Icon(Icons.calendar_today),
                    label: Text(dayString(visitDate)),
                  ),
                )
              else
                Text('Visit date ${dayString(visitDate)}'),
              if (patient?.freeReExam == true && existing.isEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                    'Free re-examination available through ${patient!.reExam!.expiresOn}. Confirmed on sync.',
                  ),
                ),
              if (loadingHistory || openingProfile)
                const LinearProgressIndicator(),
              if (dates.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 16),
                  child: InputDecorator(
                    decoration: const InputDecoration(
                      labelText: 'Attach photos to',
                    ),
                    child: DropdownButtonHideUnderline(
                      child: DropdownButton<String>(
                        value: dates.any((visit) => visit.id == existing)
                            ? existing
                            : '',
                        isExpanded: true,
                        onChanged: busy
                            ? null
                            : (value) => setState(() => existing = value ?? ''),
                        items: [
                          const DropdownMenuItem(
                            value: '',
                            child: Text('New visit'),
                          ),
                          for (final visit in dates)
                            DropdownMenuItem(
                              value: visit.id,
                              child: Text(
                                '${visit.date}${visit.createdAt.length >= 16 ? ' · ${DateTime.tryParse(visit.createdAt)?.toLocal().toString().substring(11, 16) ?? ''}' : ''}'
                                '${visit.kind == 'free-reexam' ? ' · Free re-exam' : ''}',
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
              if (patient != null &&
                  !widget.session.online &&
                  !loadingHistory &&
                  dates.isEmpty)
                const Padding(
                  padding: EdgeInsets.only(top: 8),
                  child: Text(
                    'Open this patient online once to save their previous visit dates on this phone.',
                  ),
                ),
              const SizedBox(height: 22),
              Text(
                'Prescription photos',
                style: Theme.of(context).textTheme.titleMedium,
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
                    label: const Text('Camera'),
                  ),
                  OutlinedButton.icon(
                    onPressed: busy || photos.length >= 8
                        ? null
                        : () => _pick(ImageSource.gallery),
                    icon: const Icon(Icons.photo_library_outlined),
                    label: const Text('Gallery'),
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
                            ClipRRect(
                              borderRadius: BorderRadius.circular(8),
                              child: Image.memory(
                                photo.bytes,
                                width: 92,
                                height: 92,
                                cacheWidth: 184,
                                fit: BoxFit.cover,
                              ),
                            ),
                            Positioned(
                              top: 0,
                              right: 0,
                              child: IconButton(
                                tooltip: 'Remove photo',
                                onPressed: busy
                                    ? null
                                    : () =>
                                          setState(() => photos.remove(photo)),
                                style: IconButton.styleFrom(
                                  backgroundColor: Colors.white,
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
                onPressed: busy || (existing.isNotEmpty && photos.isEmpty)
                    ? null
                    : _save,
                child: Text(
                  saving
                      ? 'Saving…'
                      : existing.isNotEmpty
                      ? 'Queue photos'
                      : 'Record visit',
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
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
