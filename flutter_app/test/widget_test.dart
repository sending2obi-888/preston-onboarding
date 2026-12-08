import 'package:flutter_test/flutter_test.dart';
import 'package:preston_onboarding/main.dart';

void main() {
  testWidgets('PrestonOnboardingApp boots cleanly', (WidgetTester tester) async {
    await tester.pumpWidget(const PrestonOnboardingApp());
    expect(find.byType(PrestonOnboardingApp), findsOneWidget);
  });
}
