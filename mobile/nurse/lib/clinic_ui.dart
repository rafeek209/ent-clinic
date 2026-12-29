import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'l10n/generated/clinic_localizations.dart';
import 'models.dart';
import 'offline_store.dart';

extension ClinicContext on BuildContext {
  ClinicLocalizations get text => ClinicLocalizations.of(this);

  String visitDateLabel(String date) {
    final value = DateTime.tryParse(date);
    return value == null
        ? date
        : MaterialLocalizations.of(this).formatMediumDate(value);
  }

  String nurseFailure(NurseFailure failure) => switch (failure) {
    NurseFailure.credentials => text.credentials,
    NurseFailure.accountRequired => text.accountRequired,
    NurseFailure.missingPhoto => text.missingPhoto,
    NurseFailure.photoLimit => text.photoLimit,
    NurseFailure.dayChanged => text.dayChanged,
    NurseFailure.alreadyRecorded => text.visitAlreadyRecorded,
    NurseFailure.accessDenied => text.accessDenied,
    NurseFailure.signInAgain => text.signInAgain,
    NurseFailure.verifyOnline => text.verifyOnline,
    NurseFailure.offlineStorage => text.offlineStorage,
    NurseFailure.reExamUnavailable => text.reexamUnavailable,
  };
}

class ClinicPreferences extends ChangeNotifier {
  ClinicPreferences(this.store, Map<String, String> saved)
    : themeMode = saved['theme'] == 'dark' ? ThemeMode.dark : ThemeMode.light,
      locale = saved['language'] == 'en'
          ? const Locale('en')
          : const Locale('ar');

  final OfflineStore store;
  ThemeMode themeMode;
  Locale locale;

  Future<void> toggleTheme() async {
    themeMode = themeMode == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark;
    notifyListeners();
    await store.savePreference('theme', themeMode.name);
  }

  Future<void> setLanguage(String language) async {
    locale = Locale(language);
    notifyListeners();
    await store.savePreference('language', language);
  }
}

class ClinicSettings extends InheritedNotifier<ClinicPreferences> {
  const ClinicSettings({
    super.key,
    required ClinicPreferences super.notifier,
    required super.child,
  });

  static ClinicPreferences of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<ClinicSettings>()!.notifier!;
}

enum _Setting { theme, arabic, english }

class ClinicSettingsMenu extends StatelessWidget {
  const ClinicSettingsMenu({super.key});

  @override
  Widget build(BuildContext context) {
    final preferences = ClinicSettings.of(context);
    final strings = context.text;
    final dark = preferences.themeMode == ThemeMode.dark;
    return PopupMenuButton<_Setting>(
      tooltip: strings.settings,
      icon: const Icon(Icons.settings_outlined),
      onSelected: (setting) async {
        try {
          switch (setting) {
            case _Setting.theme:
              await preferences.toggleTheme();
            case _Setting.arabic:
              await preferences.setLanguage('ar');
            case _Setting.english:
              await preferences.setLanguage('en');
          }
        } catch (_) {
          if (context.mounted) {
            ScaffoldMessenger.of(context)
                .showSnackBar(SnackBar(content: Text(strings.offlineStorage)));
          }
        }
      },
      itemBuilder: (context) => [
        PopupMenuItem(
          value: _Setting.theme,
          child: ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(
              dark ? Icons.light_mode_outlined : Icons.dark_mode_outlined,
            ),
            title: Text(dark ? strings.lightMode : strings.darkMode),
          ),
        ),
        const PopupMenuDivider(),
        PopupMenuItem(enabled: false, child: Text(strings.language)),
        CheckedPopupMenuItem(
          value: _Setting.arabic,
          checked: preferences.locale.languageCode == 'ar',
          child: const Text('العربية'),
        ),
        CheckedPopupMenuItem(
          value: _Setting.english,
          checked: preferences.locale.languageCode == 'en',
          child: const Text('English'),
        ),
      ],
    );
  }
}

ThemeData clinicTheme(Brightness brightness) {
  final dark = brightness == Brightness.dark;
  final primary = Color(dark ? 0xff38bdf8 : 0xff0284c7);
  final background = Color(dark ? 0xff121214 : 0xfffafaf8);
  final card = Color(dark ? 0xff1c1c1f : 0xffffffff);
  final outline = Color(dark ? 0xff27272a : 0xffe2e2dc);
  final onSurface = Color(dark ? 0xfff5f5f7 : 0xff1a1a1a);
  final scheme =
      ColorScheme.fromSeed(seedColor: primary, brightness: brightness).copyWith(
        primary: primary,
        onPrimary: Color(dark ? 0xff0f172a : 0xffffffff),
        surface: background,
        surfaceContainer: card,
        surfaceContainerLow: card,
        surfaceContainerHigh: card,
        surfaceContainerHighest: Color(dark ? 0xff27272a : 0xfff1f1ec),
        onSurface: onSurface,
        onSurfaceVariant: Color(dark ? 0xff9ca3af : 0xff52525b),
        outlineVariant: outline,
        error: Color(dark ? 0xfff87171 : 0xffba1a1a),
      );
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: background,
    appBarTheme: AppBarTheme(backgroundColor: card, foregroundColor: onSurface),
    inputDecorationTheme: InputDecorationTheme(
      border: const OutlineInputBorder(),
      enabledBorder: OutlineInputBorder(borderSide: BorderSide(color: outline)),
      filled: true,
      fillColor: card,
    ),
  );
}

final clinicDigits = TextInputFormatter.withFunction((previous, next) {
  if (!next.composing.isCollapsed) return next;
  return next.copyWith(text: latinDigits(next.text));
});
