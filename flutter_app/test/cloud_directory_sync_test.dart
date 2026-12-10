import 'package:flutter_test/flutter_test.dart';
import 'package:preston_onboarding/services/onboarding_service.dart';

void main() {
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
}
