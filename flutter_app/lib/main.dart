import 'package:material_ui/material_ui.dart';
import 'screens/auth_and_wizard_screen.dart';
import 'screens/employee_tabs.dart';
import 'screens/leadership_tabs.dart';
import 'services/onboarding_service.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const PrestonOnboardingApp());
}

class PrestonOnboardingApp extends StatefulWidget {
  const PrestonOnboardingApp({super.key});

  @override
  State<PrestonOnboardingApp> createState() => _PrestonOnboardingAppState();
}

class _PrestonOnboardingAppState extends State<PrestonOnboardingApp>
    with WidgetsBindingObserver {
  final _svc = OnboardingService.instance;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _svc.initialize();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _svc.syncKnowledgeBaseNow(silent: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final scheme = ColorScheme.fromSeed(
      seedColor: const Color(0xFF1363C6),
      brightness: Brightness.light,
    );

    final baseTheme = ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: const Color(0xFFF5F7FA),
    );
    final baseText = baseTheme.textTheme;

    return MaterialApp(
      title: 'Preston Automotive Onboarding',
      debugShowCheckedModeBanner: false,
      builder: (context, child) {
        final mq = MediaQuery.of(context);
        final currentFactor = mq.textScaler.scale(16.0) / 16.0;
        final boostedFactor = (currentFactor * 1.18).clamp(1.18, 1.6);
        return MediaQuery(
          data: mq.copyWith(
            textScaler: TextScaler.linear(boostedFactor),
          ),
          child: child ?? const SizedBox.shrink(),
        );
      },
      theme: baseTheme.copyWith(
        visualDensity: const VisualDensity(horizontal: 0.75, vertical: 0.85),
        materialTapTargetSize: MaterialTapTargetSize.padded,
        iconTheme: const IconThemeData(size: 26),
        textTheme: baseText.copyWith(
          headlineMedium: baseText.headlineMedium?.copyWith(
            fontSize: 28,
            fontWeight: FontWeight.w800,
            height: 1.25,
          ),
          headlineSmall: baseText.headlineSmall?.copyWith(
            fontSize: 24,
            fontWeight: FontWeight.w800,
            height: 1.28,
          ),
          titleLarge: baseText.titleLarge?.copyWith(
            fontSize: 21,
            fontWeight: FontWeight.w800,
            height: 1.3,
          ),
          titleMedium: baseText.titleMedium?.copyWith(
            fontSize: 17.5,
            fontWeight: FontWeight.w700,
            height: 1.35,
          ),
          titleSmall: baseText.titleSmall?.copyWith(
            fontSize: 15.5,
            fontWeight: FontWeight.w700,
            height: 1.35,
          ),
          bodyLarge: baseText.bodyLarge?.copyWith(
            fontSize: 16.5,
            height: 1.5,
          ),
          bodyMedium: baseText.bodyMedium?.copyWith(
            fontSize: 15.5,
            height: 1.5,
          ),
          bodySmall: baseText.bodySmall?.copyWith(
            fontSize: 13.8,
            height: 1.45,
          ),
          labelLarge: baseText.labelLarge?.copyWith(
            fontSize: 15.5,
            fontWeight: FontWeight.w700,
          ),
          labelMedium: baseText.labelMedium?.copyWith(
            fontSize: 13.8,
            fontWeight: FontWeight.w600,
          ),
        ),
        appBarTheme: const AppBarTheme(
          toolbarHeight: 68,
          backgroundColor: Color(0xFF121E2F),
          foregroundColor: Colors.white,
          iconTheme: IconThemeData(size: 28, color: Colors.white),
          titleTextStyle: TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.w800,
            color: Colors.white,
          ),
        ),
        navigationBarTheme: NavigationBarThemeData(
          height: 82,
          iconTheme: WidgetStateProperty.resolveWith((states) {
            final selected = states.contains(WidgetState.selected);
            return IconThemeData(
              size: selected ? 29 : 27,
              color: selected ? const Color(0xFF1363C6) : Colors.black87,
            );
          }),
          labelTextStyle: WidgetStateProperty.resolveWith((states) {
            final selected = states.contains(WidgetState.selected);
            return TextStyle(
              fontSize: 13,
              fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
            );
          }),
        ),
        navigationRailTheme: const NavigationRailThemeData(
          minWidth: 102,
          selectedIconTheme: IconThemeData(size: 29),
          unselectedIconTheme: IconThemeData(size: 26),
          selectedLabelTextStyle: TextStyle(
            fontSize: 13.5,
            fontWeight: FontWeight.w800,
          ),
          unselectedLabelTextStyle: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w600,
          ),
        ),
        cardTheme: CardThemeData(
          elevation: 1.5,
          margin: const EdgeInsets.only(bottom: 14),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
        ),
        listTileTheme: const ListTileThemeData(
          minVerticalPadding: 12,
          contentPadding: EdgeInsets.symmetric(horizontal: 18, vertical: 6),
          iconColor: Color(0xFF1363C6),
        ),
        filledButtonTheme: FilledButtonThemeData(
          style: FilledButton.styleFrom(
            minimumSize: const Size(54, 54),
            padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 15),
            iconSize: 22,
            textStyle: const TextStyle(
              fontSize: 15.5,
              fontWeight: FontWeight.w700,
            ),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
          ),
        ),
        outlinedButtonTheme: OutlinedButtonThemeData(
          style: OutlinedButton.styleFrom(
            minimumSize: const Size(52, 52),
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
            iconSize: 21,
            textStyle: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w700,
            ),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
          ),
        ),
        elevatedButtonTheme: ElevatedButtonThemeData(
          style: ElevatedButton.styleFrom(
            minimumSize: const Size(52, 52),
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
            iconSize: 21,
            textStyle: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w700,
            ),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
          ),
        ),
        textButtonTheme: TextButtonThemeData(
          style: TextButton.styleFrom(
            minimumSize: const Size(48, 48),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            iconSize: 20,
            textStyle: const TextStyle(
              fontSize: 14.5,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
        segmentedButtonTheme: SegmentedButtonThemeData(
          style: SegmentedButton.styleFrom(
            minimumSize: const Size(48, 50),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
            textStyle: const TextStyle(
              fontSize: 13.8,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
        iconButtonTheme: IconButtonThemeData(
          style: IconButton.styleFrom(
            minimumSize: const Size(50, 50),
            iconSize: 26,
            padding: const EdgeInsets.all(12),
          ),
        ),
        inputDecorationTheme: InputDecorationTheme(
          filled: true,
          fillColor: Colors.white,
          contentPadding:
              const EdgeInsets.symmetric(horizontal: 18, vertical: 19),
          labelStyle: const TextStyle(
            fontSize: 15.5,
            fontWeight: FontWeight.w600,
          ),
          floatingLabelStyle: const TextStyle(
            fontSize: 15.5,
            fontWeight: FontWeight.w700,
          ),
          hintStyle: const TextStyle(fontSize: 15),
          helperStyle: const TextStyle(fontSize: 13.5),
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
          ),
        ),
        chipTheme: baseTheme.chipTheme.copyWith(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
          labelStyle: const TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w600,
            color: Color(0xFF0F172A),
          ),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(999),
          ),
        ),
        checkboxTheme: CheckboxThemeData(
          materialTapTargetSize: MaterialTapTargetSize.padded,
          visualDensity: const VisualDensity(horizontal: 0.5, vertical: 0.5),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(5)),
        ),
        switchTheme: const SwitchThemeData(
          materialTapTargetSize: MaterialTapTargetSize.padded,
        ),
      ),
      home: ListenableBuilder(
        listenable: _svc,
        builder: (context, _) {
          if (!_svc.isInitialized) {
            return const Scaffold(
              body: Center(child: CircularProgressIndicator()),
            );
          }
          if (_svc.isGuestMode && _svc.currentUser == null) {
            return const WorkspaceShell();
          }
          if (_svc.currentUser == null) {
            return const AuthScreen();
          }
          if (_svc.currentUser!['onboardingCompleted'] != true) {
            return const OnboardingWizardScreen();
          }
          return const WorkspaceShell();
        },
      ),
    );
  }
}

class _NavSpec {
  final String label;
  final IconData icon;
  final Widget view;
  const _NavSpec(this.label, this.icon, this.view);
}

class WorkspaceShell extends StatefulWidget {
  const WorkspaceShell({super.key});

  @override
  State<WorkspaceShell> createState() => _WorkspaceShellState();
}

class _WorkspaceShellState extends State<WorkspaceShell>
    with WidgetsBindingObserver {
  int _selectedIndex = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      OnboardingService.instance.syncKnowledgeBaseNow(silent: true);
    }
  }

  Widget _buildNavIcon(_NavSpec s, OnboardingService svc) {
    if (s.label == 'Manager' && svc.pendingKbApprovalCount > 0) {
      return Badge.count(
        count: svc.pendingKbApprovalCount,
        backgroundColor: const Color(0xFFD97706),
        child: Icon(s.icon),
      );
    }
    if (s.label == 'Admin' && svc.adminAlertCount > 0) {
      return Badge.count(
        count: svc.adminAlertCount,
        backgroundColor: const Color(0xFFDC2626),
        child: Icon(s.icon),
      );
    }
    return Icon(s.icon);
  }

  @override
  Widget build(BuildContext context) {
    final svc = OnboardingService.instance;
    final isGuest = svc.isGuestMode && svc.currentUser == null;
    final user = svc.currentUser ?? {};
    final roleType = user['roleType']?.toString() ?? 'employee';
    final isLeader = !isGuest && (roleType == 'admin' || roleType == 'manager');
    final isAdmin = !isGuest && roleType == 'admin';

    final navSpecs = <_NavSpec>[
      const _NavSpec('Ask KB', Icons.psychology_outlined, AskPrestonTab()),
      const _NavSpec('Culture', Icons.policy_outlined, CultureComplianceTab()),
      if (!isGuest)
        const _NavSpec('Sales', Icons.school_outlined, SalesConsultantsTab()),
      if (!isGuest)
        const _NavSpec(
            'Role-Play', Icons.record_voice_over_outlined, RolePlayCoachTab()),
      const _NavSpec('Favorites', Icons.star_outline, FavoritesTab()),
      if (!isGuest)
        const _NavSpec('Account', Icons.badge_outlined, AccountCareerTab()),
      if (isLeader)
        const _NavSpec(
            'Manager', Icons.groups_outlined, ManagerAutomationTab()),
      if (isLeader)
        const _NavSpec(
            'Analytics', Icons.insights_outlined, WorkforceAnalyticsTab()),
      if (isAdmin)
        const _NavSpec(
            'Admin', Icons.admin_panel_settings_outlined, AdminPortalTab()),
    ];

    if (_selectedIndex >= navSpecs.length) _selectedIndex = 0;
    final screenWidth = MediaQuery.of(context).size.width;
    final wide = screenWidth >= 920;
    final showGuestCaption = screenWidth >= 520;
    final bottomNavCount = navSpecs.length < 5 ? navSpecs.length : 5;

    return Scaffold(
      appBar: AppBar(
        backgroundColor: const Color(0xFF121E2F),
        foregroundColor: Colors.white,
        title: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: Image.asset(
                'assets/app_icon.png',
                width: 34,
                height: 34,
                fit: BoxFit.cover,
              ),
            ),
            const SizedBox(width: 10),
            Flexible(
              child: Text(
                'Preston Auto • ${navSpecs[_selectedIndex].label}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style:
                    const TextStyle(fontWeight: FontWeight.w800, fontSize: 17.5),
              ),
            ),
          ],
        ),
        actions: [
          if (isGuest) ...[
            if (showGuestCaption)
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 6),
                child: Center(
                  child: Text(
                    'Guest • Notifications Off',
                    style: TextStyle(fontSize: 12.5, color: Colors.white70),
                  ),
                ),
              ),
            Padding(
              padding: const EdgeInsets.only(right: 10),
              child: Center(
                child: FilledButton.tonalIcon(
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(44, 44),
                    padding: const EdgeInsets.symmetric(
                        horizontal: 14, vertical: 10),
                  ),
                  onPressed: svc.exitGuestMode,
                  icon: const Icon(Icons.login, size: 19),
                  label: const Text('Sign In'),
                ),
              ),
            ),
          ] else
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Center(
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    maxWidth: screenWidth < 460 ? 125 : 230,
                  ),
                  child: Text(
                    screenWidth < 460
                        ? '#${user['employeeNumber'] ?? ''}'
                        : '${user['location'] ?? ''} • #${user['employeeNumber'] ?? ''}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: Colors.white70,
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
      drawer: wide
          ? null
          : Drawer(
              width: 330,
              child: SafeArea(
                child: ListView(
                  children: [
                    if (isGuest)
                      ListTile(
                        title: const Text('Guest Knowledge Base Mode',
                            style: TextStyle(fontWeight: FontWeight.w800)),
                        subtitle: const Text(
                            'Login skipped • Personal notifications & milestones paused'),
                        trailing: OutlinedButton(
                          onPressed: () {
                            Navigator.pop(context);
                            svc.exitGuestMode();
                          },
                          child: const Text('Sign In'),
                        ),
                      )
                    else
                      ListTile(
                        title: Text(user['name']?.toString() ?? '',
                            style:
                                const TextStyle(fontWeight: FontWeight.w800)),
                        subtitle: Text(
                            'Emp #${user['employeeNumber']} • ${user['location']}'),
                      ),
                    const Divider(),
                    ...List.generate(navSpecs.length, (idx) {
                      final s = navSpecs[idx];
                      return ListTile(
                        leading: _buildNavIcon(s, svc),
                        title: Text(s.label),
                        selected: _selectedIndex == idx,
                        onTap: () {
                          setState(() => _selectedIndex = idx);
                          if (s.label == 'Ask KB') {
                            svc.syncKnowledgeBaseNow(silent: true);
                          }
                          Navigator.pop(context);
                        },
                      );
                    }),
                  ],
                ),
              ),
            ),
      body: Row(
        children: [
          if (wide)
            NavigationRail(
              selectedIndex: _selectedIndex,
              onDestinationSelected: (i) {
                setState(() => _selectedIndex = i);
                if (navSpecs[i].label == 'Ask KB') {
                  svc.syncKnowledgeBaseNow(silent: true);
                }
              },
              labelType: NavigationRailLabelType.all,
              destinations: navSpecs
                  .map((s) => NavigationRailDestination(
                        icon: _buildNavIcon(s, svc),
                        label: Text(s.label),
                      ))
                  .toList(),
            ),
          Expanded(child: navSpecs[_selectedIndex].view),
        ],
      ),
      bottomNavigationBar: wide
          ? null
          : NavigationBar(
              selectedIndex: _selectedIndex < bottomNavCount
                  ? _selectedIndex
                  : bottomNavCount - 1,
              onDestinationSelected: (i) {
                setState(() => _selectedIndex = i);
                if (navSpecs[i].label == 'Ask KB') {
                  svc.syncKnowledgeBaseNow(silent: true);
                }
              },
              destinations: navSpecs
                  .take(bottomNavCount)
                  .map((s) => NavigationDestination(
                        icon: _buildNavIcon(s, svc),
                        label: s.label,
                      ))
                  .toList(),
            ),
    );
  }
}
