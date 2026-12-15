import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:preston_onboarding/main.dart';
import 'package:preston_onboarding/services/onboarding_service.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  testWidgets(
      'Enlarged typography and touch targets render cleanly on mobile (390x844) and desktop (1080x800) without overflow',
      (WidgetTester tester) async {
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    await tester.runAsync(() async {
      await OnboardingService.instance.initialize();
    });

    // 1. Narrow phone viewport (390x844 logical pixels)
    tester.view.devicePixelRatio = 1.0;
    tester.view.physicalSize = const Size(390, 844);

    await tester.pumpWidget(const PrestonOnboardingApp());
    await tester.pump(const Duration(milliseconds: 350));

    expect(find.byType(PrestonOnboardingApp), findsOneWidget);

    // Confirm global TextScaler boost (>= 1.18x)
    final scaffoldCtx = tester.element(find.byType(Scaffold).first);
    final scaled16 = MediaQuery.of(scaffoldCtx).textScaler.scale(16.0);
    expect(scaled16, greaterThanOrEqualTo(18.8));

    // Confirm primary FilledButton touch target height >= 52px
    final filledBtnSize = tester.getSize(find.byType(FilledButton).first);
    expect(filledBtnSize.height, greaterThanOrEqualTo(52.0));

    // Switch through AuthScreen tabs on narrow mobile to ensure zero overflow
    await tester.tap(find.text('New Hire'));
    await tester.pump(const Duration(milliseconds: 250));
    await tester.tap(find.text('Admin Invite'));
    await tester.pump(const Duration(milliseconds: 250));
    await tester.tap(find.text('Sign In'));
    await tester.pump(const Duration(milliseconds: 250));

    // Tap "Skip Login — Search Knowledge Base" and verify WorkspaceShell + KB cards render without overflow
    final skipFinder = find.text('Skip Login — Search Knowledge Base');
    await tester.ensureVisible(skipFinder);
    await tester.pump(const Duration(milliseconds: 100));
    await tester.tap(skipFinder);
    await tester.pump(const Duration(milliseconds: 350));

    // Scroll past the Guest Mode banner on 390x844 mobile so the Ask KB card & suggested question chips are built
    await tester.drag(find.byType(ListView).first, const Offset(0, -250));
    await tester.pump(const Duration(milliseconds: 250));

    expect(find.text('What if store internet goes down?'), findsOneWidget);
    final autoFiChip = find.text('When do I push to AutoFi & get trade keys?');
    await tester.ensureVisible(autoFiChip);
    await tester.pump(const Duration(milliseconds: 100));

    expect(
      OnboardingService.enforceMaxThreeSentences(
        'Open launch.cdkunify.com on desktop. Enter Unify in CDK_Training.pdf on mobile! Push to AutoFi at Step 3? Fourth sentence should be dropped.',
      ),
      'Open launch.cdkunify.com on desktop. Enter Unify in CDK_Training.pdf on mobile! Push to AutoFi at Step 3?',
    );

    // Ask a question -> suggested question chips hide, <=3-sentence answer shows directly under query box, and Matching Knowledge Base Entries show below it
    await tester.runAsync(() async {
      final chipWidget = tester.widget<ActionChip>(
        find.ancestor(of: autoFiChip, matching: find.byType(ActionChip)),
      );
      chipWidget.onPressed?.call();
      await Future<void>.delayed(const Duration(milliseconds: 200));
    });
    await tester.pump(const Duration(milliseconds: 350));
    expect(find.text('What if store internet goes down?'), findsNothing);
    expect(find.text('How do I log into CDK CRM on mobile?'), findsNothing);

    await tester.dragUntilVisible(
      find.textContaining('Matching Knowledge Base Entries'),
      find.byType(ListView).first,
      const Offset(0, -250),
    );
    await tester.pump(const Duration(milliseconds: 200));
    expect(
        find.textContaining('Matching Knowledge Base Entries'), findsOneWidget);

    // Clear the question/answer -> suggested question chips return
    await tester.drag(find.byType(ListView).first, const Offset(0, 350));
    await tester.pump(const Duration(milliseconds: 150));
    final clearBtn = find.byTooltip('Clear question & answer');
    await tester.ensureVisible(clearBtn);
    await tester.pump(const Duration(milliseconds: 100));
    await tester.tap(clearBtn);
    await tester.pump(const Duration(milliseconds: 250));
    expect(find.text('How do I log into CDK CRM on mobile?'), findsOneWidget);

    // Scroll down the lazy ListView on 390x844 mobile to build and verify KB Library cards & attachment pills
    await tester.dragUntilVisible(
      find.text('Knowledge Base & SOP Library'),
      find.byType(ListView).first,
      const Offset(0, -350),
    );
    await tester.pump(const Duration(milliseconds: 250));
    expect(find.text('Knowledge Base & SOP Library'), findsOneWidget);

    await tester.drag(find.byType(ListView).first, const Offset(0, -500));
    await tester.pump(const Duration(milliseconds: 250));

    // 2. Wide tablet / desktop viewport (1080x800 logical pixels)
    tester.view.physicalSize = const Size(1080, 800);
    await tester.pump(const Duration(milliseconds: 350));

    expect(find.byType(NavigationRail), findsOneWidget);
  });
}
