import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';

import 'app_update.dart';
import 'clinic_api.dart';
import 'clinic_ui.dart';
import 'firebase_options.dart';
import 'l10n/generated/clinic_localizations.dart';
import 'models.dart';
import 'nurse_session.dart';
import 'offline_store.dart';
import 'service_queue.dart';
import 'update_notice.dart';
import 'visit_screens.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp(options: clinicFirebaseOptions);
  final firestore = FirebaseFirestore.instance;
  firestore.settings = const Settings(persistenceEnabled: false);
  final store = await OfflineStore.open();
  final preferences = ClinicPreferences(store, await store.preferences());
  runApp(
    FadyClinic(
      session: NurseSession(ClinicApi(FirebaseAuth.instance, firestore), store),
      preferences: preferences,
    ),
  );
}

class FadyClinic extends StatefulWidget {
  const FadyClinic({
    super.key,
    required this.session,
    required this.preferences,
  });
  final NurseSession session;
  final ClinicPreferences preferences;

  @override
  State<FadyClinic> createState() => _FadyClinicState();
}

class _FadyClinicState extends State<FadyClinic> with WidgetsBindingObserver {
  final updates = NurseUpdates();
  Timer? _releaseTimer;
  bool _checkingRelease = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _releaseTimer = Timer.periodic(
      const Duration(minutes: 3),
      (_) => unawaited(_checkUpdate()),
    );
    unawaited(_checkUpdate());
  }

  Future<void> _checkUpdate() async {
    if (_checkingRelease || !widget.session.foreground) return;
    _checkingRelease = true;
    try {
      final available = await NurseRelease.check();
      if (mounted) updates.offer(available);
    } catch (_) {
      // A network failure must not interrupt the offline clinic workflow.
    } finally {
      _checkingRelease = false;
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    widget.session.foreground = state == AppLifecycleState.resumed;
    updates.foreground = widget.session.foreground;
    if (widget.session.foreground) {
      unawaited(updates.onResume());
      unawaited(widget.session.sync());
      unawaited(_checkUpdate());
    }
  }

  @override
  void dispose() {
    _releaseTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    updates.dispose();
    widget.session.dispose();
    widget.preferences.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final session = widget.session;
    final preferences = widget.preferences;
    return ListenableBuilder(
      listenable: preferences,
      builder: (context, _) => MaterialApp(
        onGenerateTitle: (context) => context.text.appName,
        debugShowCheckedModeBanner: false,
        locale: preferences.locale,
        localizationsDelegates: ClinicLocalizations.localizationsDelegates,
        supportedLocales: ClinicLocalizations.supportedLocales,
        theme: clinicTheme(Brightness.light),
        darkTheme: clinicTheme(Brightness.dark),
        themeMode: preferences.themeMode,
        builder: (_, child) =>
            ClinicSettings(notifier: preferences, child: child!),
        home: ListenableBuilder(
          listenable: session,
          builder: (context, _) {
            final strings = context.text;
            if (session.loading) {
              return const Scaffold(
                body: Center(child: CircularProgressIndicator()),
              );
            }
            if (session.account == null) {
              return LoginPage(session: session, updates: updates);
            }
            if (!session.approved) {
              return Scaffold(
                appBar: AppBar(
                  title: Text(strings.appName),
                  actions: const [ClinicSettingsMenu()],
                ),
                body: Center(
                  child: Padding(
                    padding: const EdgeInsets.all(28),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.lock_outline, size: 40),
                        const SizedBox(height: 16),
                        Text(switch (session.accessError) {
                          final failure? => context.nurseFailure(failure),
                          null => strings.awaitingAccess,
                        }, textAlign: TextAlign.center),
                        const SizedBox(height: 16),
                        FilledButton(
                          onPressed: session.syncing
                              ? null
                              : () => session.sync(),
                          child: Text(strings.retry),
                        ),
                        TextButton(
                          onPressed: session.signOut,
                          child: Text(strings.signOut),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            }
            return DirectoryPage(
              key: ValueKey(session.account!.uid),
              session: session,
              updates: updates,
            );
          },
        ),
      ),
    );
  }
}

class LoginPage extends StatefulWidget {
  const LoginPage({super.key, required this.session, required this.updates});
  final NurseSession session;
  final NurseUpdates updates;

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final username = TextEditingController();
  final password = TextEditingController();
  bool busy = false;
  NurseFailure? failure;
  String? authCode;

  Future<void> submit() async {
    if (busy) return;
    setState(() {
      busy = true;
      failure = null;
      authCode = null;
    });
    try {
      await widget.session.signIn(username.text, password.text);
    } on FirebaseAuthException catch (reason) {
      if (mounted) {
        setState(() => authCode = reason.code);
      }
    } on NurseFailure catch (reason) {
      if (mounted) setState(() => failure = reason);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  void dispose() {
    username.dispose();
    password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final strings = context.text;
    final error = switch ((failure, authCode)) {
      (final failure?, _) => context.nurseFailure(failure),
      (_, 'network-request-failed') => strings.loginNetwork,
      (_, final code?) when code.isNotEmpty => strings.loginFailed,
      _ => null,
    };
    return Scaffold(
      appBar: AppBar(actions: const [ClinicSettingsMenu()]),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 380),
              child: AutofillGroup(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Center(
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          color: const Color(0xff07324a),
                          borderRadius: BorderRadius.circular(22),
                        ),
                        child: Image.asset(
                          'android/app/src/main/res/drawable-nodpi/launcher_monogram.png',
                          width: 104,
                          height: 104,
                        ),
                      ),
                    ),
                    const SizedBox(height: 14),
                    Text(
                      strings.appName,
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontWeight: FontWeight.w700,
                        fontSize: 28,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(strings.nurseSignIn, textAlign: TextAlign.center),
                    const SizedBox(height: 24),
                    UpdateNotice(updates: widget.updates),
                    TextField(
                      inputFormatters: [clinicDigits],
                      controller: username,
                      enabled: !busy,
                      autofillHints: const [AutofillHints.username],
                      textDirection: TextDirection.ltr,
                      textInputAction: TextInputAction.next,
                      decoration: InputDecoration(
                        labelText: strings.username,
                        prefixIcon: const Icon(Icons.person_outline),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      inputFormatters: [clinicDigits],
                      controller: password,
                      enabled: !busy,
                      obscureText: true,
                      textDirection: TextDirection.ltr,
                      autofillHints: const [AutofillHints.password],
                      onSubmitted: (_) => submit(),
                      decoration: InputDecoration(
                        labelText: strings.password,
                        prefixIcon: const Icon(Icons.lock_outline),
                      ),
                    ),
                    if (error != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 10),
                        child: Text(
                          error,
                          style: TextStyle(
                            color: Theme.of(context).colorScheme.error,
                          ),
                        ),
                      ),
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed: busy ? null : submit,
                      child: Text(busy ? strings.signingIn : strings.signIn),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class DirectoryPage extends StatefulWidget {
  const DirectoryPage({
    super.key,
    required this.session,
    required this.updates,
  });
  final NurseSession session;
  final NurseUpdates updates;

  @override
  State<DirectoryPage> createState() => _DirectoryPageState();
}

class _DirectoryPageState extends State<DirectoryPage> {
  final search = TextEditingController();
  bool showServices = false;

  @override
  void dispose() {
    search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final session = widget.session;
    final strings = context.text;
    final query = search.text;
    final results = showServices
        ? const <PatientEntry>[]
        : findPatients(session.patients, query);
    final searching = normalizePatientSearch(query).isNotEmpty;
    final shown = searching ? results.take(20).toList() : results;

    return Scaffold(
      appBar: AppBar(
        title: Text(
          strings.appName,
          style: const TextStyle(fontWeight: FontWeight.w700),
        ),
        actions: [
          IconButton(
            tooltip: strings.syncNow,
            onPressed: session.syncing ? null : () => session.sync(full: true),
            icon: const Icon(Icons.sync),
          ),
          IconButton(
            tooltip: strings.signOut,
            onPressed: session.signOut,
            icon: const Icon(Icons.logout),
          ),
          const ClinicSettingsMenu(),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: showServices ? 1 : 0,
        onDestinationSelected: (index) {
          FocusManager.instance.primaryFocus?.unfocus();
          setState(() => showServices = index == 1);
        },
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.event_available_outlined),
            label: strings.availableReexams,
          ),
          NavigationDestination(
            icon: const Icon(Icons.receipt_long_outlined),
            label: strings.activeServices,
          ),
        ],
      ),
      floatingActionButton: showServices
          ? null
          : FloatingActionButton.extended(
              onPressed: () => Navigator.push(
                context,
                MaterialPageRoute<void>(
                  builder: (_) => PatientFormPage(session: session),
                ),
              ),
              icon: const Icon(Icons.person_add_alt_1_outlined),
              label: Text(strings.newPatient),
            ),
      body: SafeArea(
        child: showServices
            ? Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: UpdateNotice(updates: widget.updates),
                  ),
                  Expanded(
                    child: ServiceQueue(
                      api: session.api,
                      online: session.online,
                    ),
                  ),
                ],
              )
            : Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        UpdateNotice(updates: widget.updates),
                        TextField(
                          inputFormatters: [clinicDigits],
                          controller: search,
                          onChanged: (_) => setState(() {}),
                          decoration: InputDecoration(
                            prefixIcon: const Icon(Icons.search),
                            labelText: strings.searchPatients,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          searching
                              ? strings.patientCount(results.length)
                              : strings.availableReexams,
                        ),
                        if (searching && results.length > shown.length)
                          Text(strings.refinePatientSearch),
                        if (session.syncing) const LinearProgressIndicator(),
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 6),
                          child: Text(
                            [
                              if (session.pending.isNotEmpty)
                                strings.pendingCount(session.pending.length),
                              if (session.syncFailed)
                                strings.syncFailed
                              else if (session.online)
                                strings.connected
                              else if (session.directory?.fullSync == null &&
                                  session.directory != null)
                                strings.partialDirectory
                              else
                                strings.offline,
                            ].join(' · '),
                          ),
                        ),
                      ],
                    ),
                  ),
                  Expanded(
                    child: ListView.builder(
                      padding: const EdgeInsets.fromLTRB(12, 0, 12, 88),
                      itemCount:
                          (session.reexamConflicts.isEmpty ? 0 : 1) +
                          (shown.isEmpty ? 1 : shown.length),
                      itemBuilder: (context, index) {
                        final hasConflicts = session.reexamConflicts.isNotEmpty;
                        if (hasConflicts && index == 0) {
                          return ExpansionTile(
                            title: Text(
                              strings.pendingCount(
                                session.reexamConflicts.length,
                              ),
                            ),
                            children: [
                              for (final job in session.reexamConflicts)
                                ListTile(
                                  title: Text(job.patientName),
                                  subtitle: Text(strings.reexamUnavailable),
                                  trailing: TextButton(
                                    onPressed: () async {
                                      try {
                                        await session.chooseNewVisit(job);
                                      } catch (_) {
                                        if (context.mounted) {
                                          ScaffoldMessenger.of(context)
                                              .showSnackBar(
                                                SnackBar(
                                                  content: Text(
                                                    strings.visitSaveFailed,
                                                  ),
                                                ),
                                              );
                                        }
                                      }
                                    },
                                    child: Text(strings.recordAsNewVisit),
                                  ),
                                ),
                            ],
                          );
                        }
                        if (shown.isEmpty) {
                          return Padding(
                            padding: const EdgeInsets.all(16),
                            child: Center(
                              child: Text(
                                session.syncing
                                    ? strings.loadingPatients
                                    : strings.noPatients,
                              ),
                            ),
                          );
                        }
                        final patient = shown[index - (hasConflicts ? 1 : 0)];
                        return Card(
                          child: ListTile(
                            leading: const CircleAvatar(
                              child: Icon(Icons.person_outline),
                            ),
                            title: Text(patient.name),
                            subtitle: Text(
                              [
                                if (patient.address.isNotEmpty) patient.address,
                                if (patient.freeReExam) strings.freeAvailable,
                                if (patient.pending) strings.queuedCheckIn,
                              ].join(' · '),
                            ),
                            trailing: const Icon(Icons.navigate_next),
                            onTap: () => Navigator.push(
                              context,
                              MaterialPageRoute<void>(
                                builder: (_) => VisitPage(
                                  session: session,
                                  patient: patient,
                                ),
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                ],
              ),
      ),
    );
  }
}
