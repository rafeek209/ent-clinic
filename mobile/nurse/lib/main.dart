import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import 'app_update.dart';
import 'clinic_api.dart';
import 'firebase_options.dart';
import 'models.dart';
import 'nurse_session.dart';
import 'offline_store.dart';
import 'visit_screens.dart';

const _teal = Color(0xff007f79);
const _navy = Color(0xff063452);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp(options: clinicFirebaseOptions);
  final firestore = FirebaseFirestore.instance;
  firestore.settings = const Settings(persistenceEnabled: false);
  final store = await OfflineStore.open();
  runApp(
    FadyClinic(
      session: NurseSession(ClinicApi(FirebaseAuth.instance, firestore), store),
    ),
  );
}

class FadyClinic extends StatefulWidget {
  const FadyClinic({super.key, required this.session});
  final NurseSession session;

  @override
  State<FadyClinic> createState() => _FadyClinicState();
}

class _FadyClinicState extends State<FadyClinic> with WidgetsBindingObserver {
  NurseRelease? release;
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
      if (mounted) setState(() => release = available);
    } catch (_) {
      // A network failure must not interrupt the offline clinic workflow.
    } finally {
      _checkingRelease = false;
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    widget.session.foreground = state == AppLifecycleState.resumed;
    if (widget.session.foreground) {
      unawaited(widget.session.sync());
      unawaited(_checkUpdate());
    }
  }

  @override
  void dispose() {
    _releaseTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    widget.session.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final session = widget.session;
    return MaterialApp(
      title: 'Fady Clinic',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: _teal),
        scaffoldBackgroundColor: const Color(0xfff5f8f8),
        appBarTheme: const AppBarTheme(
          backgroundColor: Color(0xfff5f8f8),
          foregroundColor: _navy,
        ),
        inputDecorationTheme: const InputDecorationTheme(
          border: OutlineInputBorder(),
          filled: true,
        ),
      ),
      home: ListenableBuilder(
        listenable: session,
        builder: (context, _) {
          if (session.loading) {
            return const Scaffold(
              body: Center(child: CircularProgressIndicator()),
            );
          }
          if (session.account == null) {
            return LoginPage(session: session, release: release);
          }
          if (!session.approved) {
            return Scaffold(
              appBar: AppBar(title: const Text('Fady Clinic')),
              body: Center(
                child: Padding(
                  padding: const EdgeInsets.all(28),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.lock_outline, size: 40),
                      const SizedBox(height: 16),
                      Text(
                        session.accessError ??
                            'Waiting to verify clinic access.',
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 16),
                      FilledButton(
                        onPressed: session.syncing
                            ? null
                            : () => session.sync(),
                        child: const Text('Retry'),
                      ),
                      TextButton(
                        onPressed: session.signOut,
                        child: const Text('Sign out'),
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
            release: release,
          );
        },
      ),
    );
  }
}

class UpdateNotice extends StatelessWidget {
  const UpdateNotice({super.key, required this.release});
  final NurseRelease release;

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: ListTile(
        leading: const Icon(Icons.system_update_outlined),
        title: Text('Fady Clinic ${release.version} is available'),
        trailing: TextButton(
          onPressed: () async {
            if (!await launchUrl(
                  release.download,
                  mode: LaunchMode.externalApplication,
                ) &&
                context.mounted) {
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(
                  content: Text('Could not open the update download.'),
                ),
              );
            }
          },
          child: const Text('Download'),
        ),
      ),
    );
  }
}

class LoginPage extends StatefulWidget {
  const LoginPage({super.key, required this.session, this.release});
  final NurseSession session;
  final NurseRelease? release;

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final username = TextEditingController();
  final password = TextEditingController();
  bool busy = false;
  String? error;

  Future<void> submit() async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.session.signIn(username.text, password.text);
    } on FirebaseAuthException catch (reason) {
      if (mounted) {
        setState(
          () => error = reason.code == 'network-request-failed'
              ? 'Connect to the internet to sign in.'
              : 'Could not sign in with those credentials.',
        );
      }
    } on StateError catch (reason) {
      if (mounted) setState(() => error = reason.message);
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
  Widget build(BuildContext context) => Scaffold(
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
                  Image.asset('assets/clinic-logo.png', height: 115),
                  const SizedBox(height: 14),
                  const Text(
                    'Fady Clinic',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: _navy,
                      fontWeight: FontWeight.w700,
                      fontSize: 28,
                    ),
                  ),
                  const SizedBox(height: 4),
                  const Text('Nurse sign-in', textAlign: TextAlign.center),
                  const SizedBox(height: 24),
                  if (widget.release != null)
                    UpdateNotice(release: widget.release!),
                  TextField(
                    controller: username,
                    enabled: !busy,
                    autofillHints: const [AutofillHints.username],
                    textInputAction: TextInputAction.next,
                    decoration: const InputDecoration(
                      labelText: 'Username',
                      prefixIcon: Icon(Icons.person_outline),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: password,
                    enabled: !busy,
                    obscureText: true,
                    autofillHints: const [AutofillHints.password],
                    onSubmitted: (_) => submit(),
                    decoration: const InputDecoration(
                      labelText: 'Password',
                      prefixIcon: Icon(Icons.lock_outline),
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
                  const SizedBox(height: 16),
                  FilledButton(
                    onPressed: busy ? null : submit,
                    child: Text(busy ? 'Signing in…' : 'Sign in'),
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

class DirectoryPage extends StatefulWidget {
  const DirectoryPage({super.key, required this.session, this.release});
  final NurseSession session;
  final NurseRelease? release;

  @override
  State<DirectoryPage> createState() => _DirectoryPageState();
}

class _DirectoryPageState extends State<DirectoryPage> {
  String query = '';
  bool freeOnly = false;

  @override
  Widget build(BuildContext context) {
    final session = widget.session;
    final results = findPatients(
      session.patients.where((patient) => !freeOnly || patient.freeReExam),
      query,
    );
    return Scaffold(
      appBar: AppBar(
        title: const Text(
          'Fady Clinic',
          style: TextStyle(fontWeight: FontWeight.w700),
        ),
        actions: [
          IconButton(
            tooltip: 'Sync now',
            onPressed: session.syncing ? null : () => session.sync(full: true),
            icon: const Icon(Icons.sync),
          ),
          IconButton(
            tooltip: 'Sign out',
            onPressed: session.signOut,
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => Navigator.push(
          context,
          MaterialPageRoute<void>(
            builder: (_) => PatientFormPage(session: session),
          ),
        ),
        icon: const Icon(Icons.person_add_alt_1_outlined),
        label: const Text('New patient'),
      ),
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (widget.release != null)
                    UpdateNotice(release: widget.release!),
                  TextField(
                    onChanged: (value) => setState(() => query = value),
                    decoration: const InputDecoration(
                      prefixIcon: Icon(Icons.search),
                      labelText: 'Search by name or phone',
                    ),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 12,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      FilterChip(
                        label: const Text('Free re-exam'),
                        selected: freeOnly,
                        onSelected: (value) => setState(() => freeOnly = value),
                      ),
                      Text('${results.length} patients'),
                    ],
                  ),
                  if (session.syncing) const LinearProgressIndicator(),
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Text(
                      session.pending.isNotEmpty
                          ? '${session.pending.length} queued · ${session.syncFailed
                                ? 'Waiting to sync'
                                : session.online
                                ? 'Syncing when available'
                                : 'Offline'}'
                          : session.online
                          ? 'Connected'
                          : session.directory?.fullSync == null &&
                                session.directory != null
                          ? 'Offline · partial directory'
                          : 'Offline',
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: results.isEmpty
                  ? Center(
                      child: Text(
                        session.syncing
                            ? 'Loading patient directory…'
                            : 'No patients found',
                      ),
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.fromLTRB(12, 0, 12, 88),
                      itemCount: results.length,
                      itemBuilder: (context, index) {
                        final patient = results[index];
                        return Card(
                          child: ListTile(
                            key: ValueKey(patient.id),
                            leading: const CircleAvatar(
                              child: Icon(Icons.person_outline),
                            ),
                            title: Text(patient.name),
                            subtitle: Text(
                              [
                                if (patient.phones.isNotEmpty)
                                  patient.phones.join(', '),
                                if (patient.lastVisit != null)
                                  'Last visit ${patient.lastVisit}',
                                if (patient.freeReExam)
                                  'Free re-examination available',
                                if (patient.pending) 'Check-in queued',
                              ].join(' · '),
                            ),
                            trailing: const Icon(Icons.chevron_right),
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
