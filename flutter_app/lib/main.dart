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

    return MaterialApp(
      title: 'Preston Automotive Onboarding',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: scheme,
        scaffoldBackgroundColor: const Color(0xFFF5F7FA),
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
    final wide = MediaQuery.of(context).size.width >= 860;
    final bottomNavCount = navSpecs.length < 5 ? navSpecs.length : 5;

    return Scaffold(
      appBar: AppBar(
        backgroundColor: const Color(0xFF121E2F),
        foregroundColor: Colors.white,
        title: Text(
          'Preston Auto • ${navSpecs[_selectedIndex].label}',
          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 17),
        ),
        actions: [
          if (isGuest) ...[
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 6),
              child: Center(
                child: Text(
                  'Guest • Notifications Off',
                  style: TextStyle(fontSize: 12, color: Colors.white70),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.only(right: 10),
              child: Center(
                child: FilledButton.tonalIcon(
                  onPressed: svc.exitGuestMode,
                  icon: const Icon(Icons.login, size: 16),
                  label: const Text('Sign In'),
                ),
              ),
            ),
          ] else
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Center(
                child: Text(
                  '${user['location'] ?? ''} • #${user['employeeNumber'] ?? ''}',
                  style: const TextStyle(fontSize: 12, color: Colors.white70),
                ),
              ),
            ),
        ],
      ),
      drawer: wide
          ? null
          : Drawer(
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
