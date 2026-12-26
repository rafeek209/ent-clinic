# Fady Clinic for Android

A native Flutter nurse app. It uses the clinic's existing Firebase staff roles, patient directory, visits, and prescription photo records.

Install the signed APK from the release and sign in online once to download the offline directory. Pending check-ins and captured photos are saved on the device until they sync.

To build a release with Flutter, use `flutter build apk --release` from this directory. Supply the clinic release key through the ignored `android/key.properties` file. Publish native builds as a GitHub release tagged `nurse-vMAJOR.MINOR.PATCH` with an asset named `Fady-Clinic-MAJOR.MINOR.PATCH.apk` so installed builds can detect updates.
