import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import '../services/onboarding_service.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  String _mode = 'login'; // 'login' | 'new_emp' | 'admin_invite' | 'otp'
  bool _busy = false;
  bool _obscureLoginPw = true;
  bool _enableBiometricOnLogin = false;
  String? _error;
  String? _successMessage;

  // Login controllers
  final _loginEmailCtrl = TextEditingController();
  final _loginPwCtrl = TextEditingController();

  // New Employee Claim controllers
  final _claimEmailCtrl = TextEditingController();
  final _claimEmpNoCtrl = TextEditingController();
  Map<String, dynamic>? _matchedEmployee;
  String _passwordSetupEmail = '';
  String _passwordSetupUrl = '';
  String _passwordSetupMailtoUrl = '';

  // Admin Invite controllers
  final _invCodeCtrl = TextEditingController();
  final _invEmailCtrl = TextEditingController();
  final _invNameCtrl = TextEditingController();
  final _invPhoneCtrl = TextEditingController();
  final _invPwCtrl = TextEditingController();

  // 2FA OTP controllers
  String _challengeId = '';
  String _maskedPhone = '';
  String? _outboxCode;
  final _otpCtrl = TextEditingController();

  // Password Recovery controllers
  final _forgotEmailCtrl = TextEditingController();
  final _forgotCodeCtrl = TextEditingController();
  final _forgotNewPwCtrl = TextEditingController();
  final _forgotConfirmPwCtrl = TextEditingController();
  String _resetChallengeId = '';
  String _resetDestinationSummary = '';
  String? _resetOutboxCode;

  final _svc = OnboardingService.instance;

  @override
  void initState() {
    super.initState();
    _svc.addListener(_onServiceUpdated);
    _consumePendingPostPasswordReturn(initial: true);

    final qp = Uri.base.queryParameters;
    if ((qp['adminInvite'] ?? '').isNotEmpty) {
      _mode = 'admin_invite';
      _invCodeCtrl.text = qp['adminInvite']!;
      if ((qp['email'] ?? '').isNotEmpty) _invEmailCtrl.text = qp['email']!;
    } else if (qp['newEmployee'] == '1' || (qp['empNo'] ?? '').isNotEmpty) {
      _mode = 'new_emp';
      if ((qp['email'] ?? '').isNotEmpty) _claimEmailCtrl.text = qp['email']!;
      if ((qp['empNo'] ?? '').isNotEmpty) _claimEmpNoCtrl.text = qp['empNo']!;
    }
  }

  @override
  void dispose() {
    _svc.removeListener(_onServiceUpdated);
    super.dispose();
  }

  void _onServiceUpdated() {
    if (!mounted) return;
    _consumePendingPostPasswordReturn(initial: false);
  }

  void _consumePendingPostPasswordReturn({required bool initial}) {
    if (_svc.pendingPostPasswordLoginIdentifier.isEmpty) return;
    final ident = _svc.pendingPostPasswordLoginIdentifier;
    final banner = _svc.pendingPostPasswordBanner;
    _svc.consumePendingPostPasswordLogin();
    if (initial) {
      _mode = 'login';
      _error = null;
      _matchedEmployee = null;
      _loginEmailCtrl.text = ident;
      _loginPwCtrl.clear();
      _successMessage = banner;
    } else {
      setState(() {
        _mode = 'login';
        _error = null;
        _matchedEmployee = null;
        _loginEmailCtrl.text = ident;
        _loginPwCtrl.clear();
        _successMessage = banner;
      });
    }
  }

  Future<void> _requestPasswordRecovery() async {
    setState(() {
      _busy = true;
      _error = null;
      _successMessage = null;
    });
    try {
      final res = await _svc.requestPasswordReset(_forgotEmailCtrl.text);
      setState(() {
        _resetChallengeId = res['challengeId'].toString();
        _resetDestinationSummary =
            '${res['maskedPhone'] ?? 'your phone'} and ${res['email']}';
        _resetOutboxCode = res['outboxVerificationCode']?.toString();
        _forgotCodeCtrl.clear();
        _forgotNewPwCtrl.clear();
        _forgotConfirmPwCtrl.clear();
        _mode = 'forgot_confirm';
      });
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirmPasswordRecovery() async {
    final pwErr = OnboardingService.validatePasswordRules(
      _forgotNewPwCtrl.text,
      label: 'New password',
    );
    if (pwErr != null) {
      setState(() => _error = pwErr);
      return;
    }
    if (_forgotNewPwCtrl.text != _forgotConfirmPwCtrl.text) {
      setState(() => _error = 'New passwords do not match.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _successMessage = null;
    });
    try {
      await _svc.confirmPasswordReset(
        challengeId: _resetChallengeId,
        code: _forgotCodeCtrl.text,
        newPassword: _forgotNewPwCtrl.text,
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Password updated! Signed in.')),
        );
      }
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _maybeCompleteBiometricEnrollment() async {
    if (!_enableBiometricOnLogin || kIsWeb) return;
    _enableBiometricOnLogin = false;
    try {
      await _svc.enableBiometricForCurrentUser(verifyPrompt: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'Signed in! Biometric note: ${e.toString().replaceFirst('Exception: ', '')}',
            ),
          ),
        );
      }
    }
  }

  Future<void> _submitLogin() async {
    setState(() {
      _busy = true;
      _error = null;
      _successMessage = null;
    });
    try {
      final res = await _svc.login(_loginEmailCtrl.text, _loginPwCtrl.text);
      if (res['requires2fa'] == true) {
        setState(() {
          _challengeId = res['challengeId'] as String;
          _maskedPhone = (res['maskedPhone'] ?? 'your phone').toString();
          _outboxCode = res['outboxVerificationCode']?.toString();
          _mode = 'otp';
        });
      } else {
        await _maybeCompleteBiometricEnrollment();
      }
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitBiometricLogin() async {
    if (!_svc.isBiometricEnrolledOnDevice &&
        _loginEmailCtrl.text.trim().isNotEmpty &&
        _loginPwCtrl.text.isNotEmpty) {
      setState(() => _enableBiometricOnLogin = true);
      await _submitLogin();
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _successMessage = null;
    });
    try {
      await _svc.loginWithBiometrics();
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyNewEmpMatch() async {
    setState(() {
      _busy = true;
      _error = null;
      _successMessage = null;
    });
    try {
      final res = await _svc.requestNewHirePasswordEmail(
        _claimEmailCtrl.text,
        _claimEmpNoCtrl.text,
      );
      final emp = Map<String, dynamic>.from(res['matchedEmployee'] as Map);
      setState(() {
        _matchedEmployee = emp;
        _passwordSetupEmail =
            (res['email'] ?? emp['email'] ?? '').toString();
        _passwordSetupUrl = (res['passwordSetupUrl'] ?? '').toString();
        _passwordSetupMailtoUrl = (res['mailtoUrl'] ?? '').toString();
      });
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _launchBrowserOrCopy(String url, String fallbackLabel) async {
    if (url.isEmpty) return;
    final opened = await _svc.openExternalUrl(url);
    if (!opened && mounted) {
      await Clipboard.setData(ClipboardData(text: url));
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Copied $fallbackLabel to clipboard!')),
      );
    }
  }

  Future<void> _acceptAdminInvite() async {
    final pwErr = OnboardingService.validatePasswordRules(
      _invPwCtrl.text,
      label: 'Admin password',
    );
    if (pwErr != null) {
      setState(() => _error = pwErr);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await _svc.acceptAdminInvite(
        inviteToken: _invCodeCtrl.text,
        email: _invEmailCtrl.text,
        name: _invNameCtrl.text,
        phone: _invPhoneCtrl.text,
        password: _invPwCtrl.text,
      );
      if (res['requires2fa'] == true) {
        setState(() {
          _challengeId = res['challengeId'] as String;
          _maskedPhone = (res['maskedPhone'] ?? 'your phone').toString();
          _outboxCode = res['outboxVerificationCode']?.toString();
          _mode = 'otp';
        });
      }
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitOtp() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await _svc.verify2fa(_challengeId, _otpCtrl.text);
      await _maybeCompleteBiometricEnrollment();
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF121E2F),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 22),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 560),
              child: Card(
                elevation: 4,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Padding(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 22, vertical: 26),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          Container(
                            width: 52,
                            height: 52,
                            decoration: BoxDecoration(
                              color: const Color(0xFF121E2F),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            alignment: Alignment.center,
                            child: const Text(
                              'P',
                              style: TextStyle(
                                color: Colors.white,
                                fontWeight: FontWeight.w800,
                                fontSize: 25,
                              ),
                            ),
                          ),
                          const SizedBox(width: 14),
                          const Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'PRESTON AUTOMOTIVE GROUP',
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w800,
                                    letterSpacing: 0.7,
                                    color: Color(0xFF1363C6),
                                  ),
                                ),
                                SizedBox(height: 2),
                                Text(
                                  'Onboarding & AI Coaching',
                                  style: TextStyle(
                                    fontSize: 20,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 20),
                      if (_mode == 'login' ||
                          _mode == 'new_emp' ||
                          _mode == 'admin_invite')
                        SegmentedButton<String>(
                          showSelectedIcon: false,
                          segments: const [
                            ButtonSegment(
                                value: 'login', label: Text('Sign In')),
                            ButtonSegment(
                                value: 'new_emp', label: Text('New Hire')),
                            ButtonSegment(
                                value: 'admin_invite',
                                label: Text('Admin Invite')),
                          ],
                          selected: {_mode},
                          onSelectionChanged: (s) {
                            setState(() {
                              _mode = s.first;
                              _error = null;
                              _successMessage = null;
                              _matchedEmployee = null;
                            });
                          },
                        ),
                      if (_error != null) ...[
                        const SizedBox(height: 16),
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: const Color(0xFFFEE2E2),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text(
                            _error!,
                            style: const TextStyle(
                                color: Color(0xFFB91C1C), fontSize: 14),
                          ),
                        ),
                      ],
                      if (_successMessage != null) ...[
                        const SizedBox(height: 16),
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: const Color(0xFFDCFCE7),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: const Color(0xFF86EFAC)),
                          ),
                          child: Text(
                            _successMessage!,
                            style: const TextStyle(
                              color: Color(0xFF166534),
                              fontSize: 14,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                      const SizedBox(height: 20),
                      if (_mode == 'login') _buildLoginForm(),
                      if (_mode == 'forgot_request') _buildForgotRequestForm(),
                      if (_mode == 'forgot_confirm') _buildForgotConfirmForm(),
                      if (_mode == 'new_emp') _buildNewEmployeeForm(),
                      if (_mode == 'admin_invite') _buildAdminInviteForm(),
                      if (_mode == 'otp') _buildOtpForm(),
                      const SizedBox(height: 18),
                      const Divider(),
                      const SizedBox(height: 12),
                      OutlinedButton.icon(
                        onPressed: _busy
                            ? null
                            : () => _svc.skipLoginToKnowledgeBase(),
                        icon: const Icon(Icons.search_outlined, size: 22),
                        label: const Text(
                          'Skip Login — Search Knowledge Base',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ),
                      const SizedBox(height: 10),
                      const Text(
                        'No login required to search SOPs & ask questions. If you skip login, you won\'t receive personal notifications or onboarding milestone updates.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 13,
                          color: Colors.black54,
                          height: 1.45,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildLoginForm() {
    final enrolledUser = _svc.biometricEnrolledUser;
    final enrolledName = (enrolledUser?['name'] ?? '').toString().trim();
    final bioBtnLabel = _svc.isBiometricEnrolledOnDevice && enrolledName.isNotEmpty
        ? 'Sign In as $enrolledName (Fingerprint / Face)'
        : 'Sign In with Fingerprint / Face';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: _loginEmailCtrl,
          autocorrect: false,
          enableSuggestions: false,
          decoration: const InputDecoration(
            labelText: 'Username or Email Address',
            hintText: 'e.g. Test Account or name@prestonmotor.com',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 14),
        TextField(
          controller: _loginPwCtrl,
          obscureText: _obscureLoginPw,
          decoration: InputDecoration(
            labelText: 'Password',
            border: const OutlineInputBorder(),
            suffixIcon: IconButton(
              tooltip: _obscureLoginPw ? 'Show password' : 'Hide password',
              icon: Icon(
                _obscureLoginPw
                    ? Icons.visibility_outlined
                    : Icons.visibility_off_outlined,
              ),
              onPressed: () {
                setState(() => _obscureLoginPw = !_obscureLoginPw);
              },
            ),
          ),
        ),
        const SizedBox(height: 6),
        Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 8,
          runSpacing: 4,
          children: [
            if (!kIsWeb)
              InkWell(
                borderRadius: BorderRadius.circular(8),
                onTap: () => setState(
                  () => _enableBiometricOnLogin = !_enableBiometricOnLogin,
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      SizedBox(
                        width: 36,
                        height: 36,
                        child: Checkbox(
                          value: _enableBiometricOnLogin,
                          onChanged: (v) => setState(
                            () => _enableBiometricOnLogin = v == true,
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      const Flexible(
                        child: Text(
                          'Enable Fingerprint / Face',
                          style: TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            TextButton(
              onPressed: () {
                setState(() {
                  _error = null;
                  _successMessage = null;
                  final entered = _loginEmailCtrl.text.trim();
                  if (entered.contains('@')) {
                    _forgotEmailCtrl.text = entered;
                  }
                  _mode = 'forgot_request';
                });
              },
              child: const Text('Forgot Password?'),
            ),
          ],
        ),
        const SizedBox(height: 8),
        FilledButton(
          onPressed: _busy ? null : _submitLogin,
          child: Text(_busy ? 'Verifying...' : 'Continue with Phone 2FA'),
        ),
        if (!kIsWeb) ...[
          const SizedBox(height: 14),
          Row(
            children: [
              const Expanded(child: Divider()),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 10),
                child: Text(
                  'OR BIOMETRIC LOGIN',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 0.6,
                    color: Colors.grey.shade600,
                  ),
                ),
              ),
              const Expanded(child: Divider()),
            ],
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              minimumSize: const Size(56, 56),
              foregroundColor: const Color(0xFF1363C6),
              backgroundColor: const Color(0xFFF0F7FF),
              side: const BorderSide(color: Color(0xFF60A5FA), width: 1.5),
            ),
            onPressed: _busy ? null : _submitBiometricLogin,
            icon: const Icon(Icons.fingerprint, size: 25),
            label: Text(
              bioBtnLabel,
              textAlign: TextAlign.center,
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
          const SizedBox(height: 8),
          Text(
            _svc.isBiometricEnrolledOnDevice
                ? 'Tap above to authenticate with your phone\'s Fingerprint or Face Unlock.'
                : 'First time? Enter your username & password above and tap here (or check Enable Fingerprint / Face) to link biometrics.',
            textAlign: TextAlign.center,
            style: const TextStyle(
              fontSize: 12.5,
              color: Colors.black54,
              height: 1.4,
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildNewEmployeeForm() {
    if (_matchedEmployee == null) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'Welcome to Preston! Enter your Username (or Registered Email) and Employee Number for the first time and we will email you a link to create your new password in the browser.',
            style: TextStyle(fontSize: 13, color: Colors.black87, height: 1.4),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _claimEmailCtrl,
            decoration: const InputDecoration(
              labelText: 'Username or Registered Email Address',
              hintText: 'e.g. Test Account or alex.rivera@prestonmotor.com',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _claimEmpNoCtrl,
            decoration: const InputDecoration(
              labelText: 'Employee Number',
              hintText: 'e.g. 9201',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _busy ? null : _verifyNewEmpMatch,
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Text(_busy
                  ? 'Sending Password Email...'
                  : 'Verify & Send Password Creation Email'),
            ),
          ),
        ],
      );
    }

    final empName = (_matchedEmployee!['name'] ?? '').toString();
    final empNo = (_matchedEmployee!['employeeNumber'] ?? '').toString();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFFDCFCE7),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: const Color(0xFF86EFAC)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(Icons.mark_email_read_outlined,
                      size: 19, color: Color(0xFF166534)),
                  SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Password Creation Email Sent!',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: Color(0xFF166534),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                'Employee: $empName (#$empNo)\nSent To: $_passwordSetupEmail',
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFF14532D),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Text(
          'Open the link sent to $_passwordSetupEmail to create your new password in your web browser. Once you finish creating your password, the browser page will direct you right back to this app to sign in with your new credential.',
          style:
              const TextStyle(fontSize: 13, color: Colors.black87, height: 1.4),
        ),
        const SizedBox(height: 16),
        if (_passwordSetupUrl.isNotEmpty)
          FilledButton.icon(
            onPressed: () => _launchBrowserOrCopy(
                _passwordSetupUrl, 'password creation browser link'),
            icon: const Icon(Icons.open_in_browser_outlined, size: 19),
            label: const Padding(
              padding: EdgeInsets.symmetric(vertical: 12),
              child: Text('Open Password Creation Link in Browser'),
            ),
          ),
        if (_passwordSetupMailtoUrl.isNotEmpty) ...[
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: () =>
                _launchBrowserOrCopy(_passwordSetupMailtoUrl, 'email draft'),
            icon: const Icon(Icons.email_outlined, size: 18),
            label: const Padding(
              padding: EdgeInsets.symmetric(vertical: 11),
              child: Text('Open / Send via Email App'),
            ),
          ),
        ],
        const SizedBox(height: 8),
        TextButton(
          onPressed: () {
            setState(() {
              _loginEmailCtrl.text = empName.isNotEmpty ? empName : _passwordSetupEmail;
              _matchedEmployee = null;
              _mode = 'login';
            });
          },
          child: const Text('Back to Sign In'),
        ),
      ],
    );
  }

  Widget _buildAdminInviteForm() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: _invCodeCtrl,
          decoration: const InputDecoration(
            labelText: 'Admin Invite Code (PAG-ADM-...)',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _invEmailCtrl,
          decoration: const InputDecoration(
            labelText: 'Invited Email Address',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _invNameCtrl,
          decoration: const InputDecoration(
            labelText: 'Your Full Name',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _invPhoneCtrl,
          decoration: const InputDecoration(
            labelText: 'Mobile Phone (for 2FA)',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _invPwCtrl,
          obscureText: true,
          decoration: const InputDecoration(
            labelText: 'Create Admin Password',
            helperText: '8+ chars, 1 capital letter, 1 number, 1 special char',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _busy ? null : _acceptAdminInvite,
          child: const Padding(
            padding: EdgeInsets.symmetric(vertical: 12),
            child: Text('Create Admin Account'),
          ),
        ),
      ],
    );
  }

  Widget _buildOtpForm() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Phone 2-Factor Verification',
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 4),
        Text(
          'Enter the 6-digit SMS code sent to $_maskedPhone.',
          style: const TextStyle(fontSize: 13, color: Colors.black54),
        ),
        if (_outboxCode != null && _outboxCode!.isNotEmpty) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFFDBEAFE),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    'Instant Outbox SMS Code: $_outboxCode',
                    style: const TextStyle(
                        fontWeight: FontWeight.w700, fontSize: 13.5),
                  ),
                ),
                TextButton(
                  onPressed: () => setState(() => _otpCtrl.text = _outboxCode!),
                  child: const Text('Use Code'),
                ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 14),
        TextField(
          controller: _otpCtrl,
          keyboardType: TextInputType.number,
          maxLength: 6,
          decoration: const InputDecoration(
            labelText: '6-Digit Verification Code',
            border: OutlineInputBorder(),
          ),
        ),
        if (!kIsWeb) ...[
          const SizedBox(height: 6),
          InkWell(
            borderRadius: BorderRadius.circular(8),
            onTap: () => setState(
              () => _enableBiometricOnLogin = !_enableBiometricOnLogin,
            ),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  SizedBox(
                    width: 36,
                    height: 36,
                    child: Checkbox(
                      value: _enableBiometricOnLogin,
                      onChanged: (v) => setState(
                        () => _enableBiometricOnLogin = v == true,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  const Expanded(
                    child: Text(
                      'Enable Fingerprint / Face Sign-In on this device',
                      style:
                          TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: 14),
        Row(
          children: [
            OutlinedButton(
              onPressed: () => setState(() => _mode = 'login'),
              child: const Text('Back'),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: FilledButton(
                onPressed: _busy ? null : _submitOtp,
                child: const Text('Verify & Sign In'),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildForgotRequestForm() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Password Recovery',
          style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 6),
        const Text(
          'Enter your account email address. We will send a 6-digit recovery code to your registered 2FA phone via SMS and to your email.',
          style: TextStyle(fontSize: 13.5, color: Colors.black54),
        ),
        const SizedBox(height: 16),
        TextField(
          controller: _forgotEmailCtrl,
          decoration: const InputDecoration(
            labelText: 'Registered Email Address',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 18),
        Row(
          children: [
            OutlinedButton(
              onPressed: () => setState(() {
                _error = null;
                _mode = 'login';
              }),
              child: const Text('Back'),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: FilledButton(
                onPressed: _busy ? null : _requestPasswordRecovery,
                child: Text(_busy ? 'Sending...' : 'Send Recovery Code'),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildForgotConfirmForm() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Reset Your Password',
          style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 6),
        Text(
          'Enter the 6-digit recovery code sent to $_resetDestinationSummary.',
          style: const TextStyle(fontSize: 13.5, color: Colors.black54),
        ),
        if (_resetOutboxCode != null && _resetOutboxCode!.isNotEmpty) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFFDBEAFE),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    'Instant Outbox Code: $_resetOutboxCode',
                    style: const TextStyle(
                        fontWeight: FontWeight.w700, fontSize: 13.5),
                  ),
                ),
                TextButton(
                  onPressed: () =>
                      setState(() => _forgotCodeCtrl.text = _resetOutboxCode!),
                  child: const Text('Use Code'),
                ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 14),
        TextField(
          controller: _forgotCodeCtrl,
          keyboardType: TextInputType.number,
          maxLength: 6,
          decoration: const InputDecoration(
            labelText: '6-Digit Recovery Code',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _forgotNewPwCtrl,
          obscureText: true,
          decoration: const InputDecoration(
            labelText: 'New Password',
            helperText: '8+ chars, 1 capital letter, 1 number, 1 special char',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 14),
        TextField(
          controller: _forgotConfirmPwCtrl,
          obscureText: true,
          decoration: const InputDecoration(
            labelText: 'Confirm New Password',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 18),
        Row(
          children: [
            OutlinedButton(
              onPressed: () => setState(() {
                _error = null;
                _mode = 'forgot_request';
              }),
              child: const Text('Back'),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: FilledButton(
                onPressed: _busy ? null : _confirmPasswordRecovery,
                child: Text(_busy ? 'Updating...' : 'Reset & Sign In'),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

// =========================================================
// 6-QUESTION ONBOARDING SETUP WIZARD
// =========================================================
class OnboardingWizardScreen extends StatefulWidget {
  const OnboardingWizardScreen({super.key});

  @override
  State<OnboardingWizardScreen> createState() => _OnboardingWizardScreenState();
}

class _OnboardingWizardScreenState extends State<OnboardingWizardScreen> {
  final _svc = OnboardingService.instance;
  late String _location;
  late String _role;
  final _startDateCtrl = TextEditingController(
      text: DateTime.now().toIso8601String().substring(0, 10));
  bool _soldCarsBefore = false;
  bool _soldAtPrestonBefore = false;
  final _soldWhereCtrl = TextEditingController();
  final _supervisorCtrl = TextEditingController(text: 'Theresa Whalen');
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _location = _svc.currentUser?['location']?.toString() ??
        OnboardingService.prestonLocations.first;
    if (!OnboardingService.prestonLocations.contains(_location)) {
      _location = OnboardingService.prestonLocations.first;
    }
    _role = _svc.currentUser?['jobRole']?.toString() ??
        OnboardingService.prestonRoles.first;
    if (!OnboardingService.prestonRoles.contains(_role)) {
      _role = OnboardingService.prestonRoles.first;
    }
  }

  Future<void> _submit() async {
    setState(() => _saving = true);
    try {
      await _svc.completeOnboardingSetup(
        location: _location,
        startDate: _startDateCtrl.text,
        soldCarsBefore: _soldCarsBefore,
        soldWhere: _soldCarsBefore ? _soldWhereCtrl.text : '',
        soldAtPrestonBefore: _soldCarsBefore && _soldAtPrestonBefore,
        jobRole: _role,
        supervisorName: _supervisorCtrl.text,
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
                'Welcome Packet emailed, CRM/DMS logins provisioned & Culture Mentor assigned!'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Preston Onboarding Setup')),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 700),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      'Complete Your 6 Onboarding Questions',
                      style:
                          TextStyle(fontSize: 21, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      'This configures your dealership profile, provisions CRM/DMS/Dialer logins, pairs your Culture Mentor, and dispatches your Day 1 Welcome Packet.',
                      style: TextStyle(color: Colors.black54),
                    ),
                    const SizedBox(height: 22),
                    DropdownButtonFormField<String>(
                      isExpanded: true,
                      initialValue: _location,
                      decoration: const InputDecoration(
                        labelText: '1. What location are you at?',
                        border: OutlineInputBorder(),
                      ),
                      items: OnboardingService.prestonLocations
                          .map((l) => DropdownMenuItem(
                                value: l,
                                child: Text(
                                  l,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ))
                          .toList(),
                      onChanged: (v) =>
                          setState(() => _location = v ?? _location),
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      controller: _startDateCtrl,
                      decoration: const InputDecoration(
                        labelText: '2. What was your start date? (YYYY-MM-DD)',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 16),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('3. Have you sold cars before?'),
                      value: _soldCarsBefore,
                      onChanged: (v) => setState(() => _soldCarsBefore = v),
                    ),
                    if (_soldCarsBefore) ...[
                      TextField(
                        controller: _soldWhereCtrl,
                        decoration: const InputDecoration(
                          labelText:
                              '4. If so, then where? (Dealership / Group)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                      CheckboxListTile(
                        contentPadding: EdgeInsets.zero,
                        title: const Text(
                            'I previously sold at Preston Automotive Group'),
                        value: _soldAtPrestonBefore,
                        onChanged: (v) =>
                            setState(() => _soldAtPrestonBefore = v ?? false),
                      ),
                    ],
                    const SizedBox(height: 14),
                    DropdownButtonFormField<String>(
                      isExpanded: true,
                      initialValue: _role,
                      decoration: const InputDecoration(
                        labelText: '5. What is your role?',
                        border: OutlineInputBorder(),
                      ),
                      items: OnboardingService.prestonRoles
                          .map((r) => DropdownMenuItem(
                                value: r,
                                child: Text(
                                  r,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ))
                          .toList(),
                      onChanged: (v) => setState(() => _role = v ?? _role),
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      controller: _supervisorCtrl,
                      decoration: const InputDecoration(
                        labelText: '6. Who is your supervisor?',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 22),
                    FilledButton(
                      onPressed: _saving ? null : _submit,
                      child: Text(
                        _saving
                            ? 'Provisioning Access...'
                            : 'Provision Logins, Assign Buddy & Launch App',
                        textAlign: TextAlign.center,
                      ),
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
