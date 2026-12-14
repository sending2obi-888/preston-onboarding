import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:preston_onboarding/services/onboarding_service.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test(
      'Dart OnboardingService seals/unseals encrypted Cloud Directory payloads and interoperates 100% with Web/Node JS seal vectors',
      () {
    // 1. Exact seal vector produced by web_app/engine/cloud_directory_sync.mjs
    const jsSealVector =
        'v1:da40ef823ea4fff7fb8c900f0ff0b9bb:816d48e7e9f31226af098d7fffd75949308aac4a6953957cebb6b1e305525818:bt91Olt1Uh34ae7sLfZJTiLH9RjLsun+0IJKL1nJjYghHhXczkgMRQzDsQ7Jyg1QN9nTRRIklPL6mah2DFKwypNOIIGDEXdeJ5A=';

    final unsealedFromJs = OnboardingService.unsealDirectoryPayload(jsSealVector);
    expect(unsealedFromJs, isNotNull);
    final users = unsealedFromJs!['users'] as List;
    expect(users.length, 1);
    expect((users.first as Map)['id'], 'u-cross-1');
    expect((users.first as Map)['username'], 'cross_admin');
    expect((users.first as Map)['roleType'], 'admin');

    // 2. Round-trip Dart seal -> unseal + MAC tamper rejection
    final dartPayload = <String, dynamic>{
      'users': [
        {
          'id': 'u-adm-mobile-1',
          'username': 'mobile_admin',
          'name': 'Mobile Created Admin',
          'roleType': 'admin',
          'status': 'active',
        }
      ],
      'deletedUserKeys': <String, String>{},
    };
    final sealed = OnboardingService.sealDirectoryPayload(dartPayload);
    expect(sealed.startsWith('v1:'), isTrue);
    expect(sealed.contains('mobile_admin'), isFalse);

    final parts = sealed.split(':');
    final badMacFirst = parts[2][0] == 'a' ? 'b' : 'a';
    final tampered =
        '${parts[0]}:${parts[1]}:$badMacFirst${parts[2].substring(1)}:${parts[3]}';
    expect(OnboardingService.unsealDirectoryPayload(tampered), isNull);

    final unsealedDart = OnboardingService.unsealDirectoryPayload(sealed);
    expect(unsealedDart, isNotNull);
    expect(((unsealedDart!['users'] as List).first as Map)['username'],
        'mobile_admin');
  });

  test(
      'Native BiometricPrompt enrollment, sign-out persistence, 1-tap loginWithBiometrics, and disableBiometricLogin',
      () async {
    SharedPreferences.setMockInitialValues({});
    const channel = MethodChannel('com.prestonmotor.onboarding/files');
    var promptShouldSucceed = true;

    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, (MethodCall call) async {
      if (call.method == 'getInitialDeepLink') return null;
      if (call.method == 'checkBiometricAvailable') {
        return <String, dynamic>{
          'available': true,
          'enrolled': true,
          'reason': 'Ready',
        };
      }
      if (call.method == 'authenticateBiometric') {
        return <String, dynamic>{
          'ok': promptShouldSucceed,
          'cancelled': false,
          'error': promptShouldSucceed ? '' : 'Sensor mismatch',
        };
      }
      return null;
    });

    final svc = OnboardingService.instance;
    await svc.initialize();
    expect(svc.biometricHardwareAvailable, isTrue);
    expect(svc.biometricSystemEnrolled, isTrue);

    // Sign in as Admin #8886 and enable Biometric Sign-In
    final loginRes = await svc.login('8886', 'Admin703!1');
    expect(loginRes['requires2fa'], isTrue);
    await svc.verify2fa(
      loginRes['challengeId'].toString(),
      loginRes['outboxVerificationCode'].toString(),
    );
    expect(svc.currentUser, isNotNull);

    await svc.enableBiometricForCurrentUser(verifyPrompt: true);
    expect(svc.isBiometricEnrolledOnDevice, isTrue);
    expect(svc.isBiometricEnabledForCurrentUser, isTrue);

    // Sign out -> biometric enrollment remains linked to device for 1-tap login
    await svc.logout();
    expect(svc.currentUser, isNull);
    expect(svc.isBiometricEnrolledOnDevice, isTrue);

    // Failed sensor check rejects sign-in
    promptShouldSucceed = false;
    await expectLater(svc.loginWithBiometrics(), throwsException);
    expect(svc.currentUser, isNull);

    // 1-tap Biometric Sign-In succeeds when hardware prompt succeeds!
    promptShouldSucceed = true;
    await svc.loginWithBiometrics();
    expect(svc.currentUser, isNotNull);
    expect(svc.currentUser!['employeeNumber'], '8886');

    // Verify Test Account (#0001) added via Manually Add Another Administrator is listed as admin at top of Admin Directory
    final created0001 = await svc.adminCreateManualAdmin(
      username: 'test_admin_0001',
      password: 'Valid9!Password',
      name: 'Test Account',
      employeeNumber: '0001',
    );
    expect((created0001['user'] as Map)['roleType'], 'admin');
    expect((created0001['user'] as Map)['jobRole'], 'Platform Administrator');

    final overviewUsers =
        List<Map<String, dynamic>>.from(svc.adminOverview!['users'] as List);
    final found0001 = overviewUsers
        .firstWhere((u) => u['employeeNumber'].toString() == '0001');
    expect(found0001['roleType'], 'admin');

    // Verify all admins sort at the top of adminOverview['users']
    final firstNonAdmin =
        overviewUsers.indexWhere((u) => u['roleType'] != 'admin');
    final lastAdmin =
        overviewUsers.lastIndexWhere((u) => u['roleType'] == 'admin');
    if (firstNonAdmin >= 0) {
      expect(lastAdmin < firstNonAdmin, isTrue);
    }

    // Verify Edit Login & Role (adminUpdateUserCredentials with roleType)
    await svc.adminUpdateUserCredentials(
      userId: found0001['id'].toString(),
      roleType: 'manager',
    );
    final afterDemote = List<Map<String, dynamic>>.from(
            svc.adminOverview!['users'] as List)
        .firstWhere((u) => u['employeeNumber'].toString() == '0001');
    expect(afterDemote['roleType'], 'manager');

    await svc.adminUpdateUserCredentials(
      userId: found0001['id'].toString(),
      roleType: 'admin',
    );
    final afterRePromote = List<Map<String, dynamic>>.from(
            svc.adminOverview!['users'] as List)
        .firstWhere((u) => u['employeeNumber'].toString() == '0001');
    expect(afterRePromote['roleType'], 'admin');

    // Disable Biometric Sign-In
    await svc.disableBiometricLogin();
    expect(svc.isBiometricEnrolledOnDevice, isFalse);

    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, null);
  });
}
