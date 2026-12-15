import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';
import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class OnboardingService extends ChangeNotifier {
  OnboardingService._();
  static final OnboardingService instance = OnboardingService._();

  static const MethodChannel _filesChannel =
      MethodChannel('com.prestonmotor.onboarding/files');

  static const String _envApiBase = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: '',
  );
  static const String _envAdminName = String.fromEnvironment(
    'INITIAL_ADMIN_NAME',
    defaultValue: 'Obi Onyeador',
  );
  static const String _envAdminEmail = String.fromEnvironment(
    'INITIAL_ADMIN_EMAIL',
    defaultValue: 'oonyeador@prestonmotor.com',
  );
  static const String _envAdminEmpNo = String.fromEnvironment(
    'INITIAL_ADMIN_EMPLOYEE_NUMBER',
    defaultValue: '8886',
  );
  static const String _envAdminPhone = String.fromEnvironment(
    'INITIAL_ADMIN_PHONE',
    defaultValue: '',
  );
  static const String _envAdminPassword = String.fromEnvironment(
    'INITIAL_ADMIN_PASSWORD',
    defaultValue: '',
  );
  static const int _admin8886HashRev = 2;
  static const String _defaultAdmin8886PwHash =
      'sha256:bc2e8236793b6770b274bb656726e406:5e3d4257f53badbbbc3631009e114fa20336a5660182609cc87eb80d52230967';
  static const String _envDemoManagerPw = String.fromEnvironment(
    'DEMO_MANAGER_PASSWORD',
    defaultValue: '',
  );
  static const String _envDemoEmployeePw = String.fromEnvironment(
    'DEMO_EMPLOYEE_PASSWORD',
    defaultValue: '',
  );

  static const String _kbSyncNtfyTopic = 'pag_kb_sync_7f3a9d2e4b8c105a';
  static const String _kbFilesNtfyTopic = 'pag_kb_files_7f3a9d2e4b8c105a';
  static const String _kbCloudCheckpointUrl =
      'https://api.restful-api.dev/objects/ff808181a2289a8e01a258953c610d65';
  static const String _kbStaticSnapshotUrl =
      'https://sending2obi-888.github.io/preston-onboarding/kb_cloud_snapshot.json';

  static const String _dirSyncNtfyTopic = 'pag_dir_sync_9c4e2a7b1d6f803e';
  static const String _dirFilesNtfyTopic = 'pag_dir_files_9c4e2a7b1d6f803e';
  static const String _dirCloudCheckpointUrl =
      'https://api.restful-api.dev/objects/ff808181a2289a8e01a2607f384063ec';
  static const String _dirSealDomainPhrase =
      'pag-onboarding-dir-seal-v1:9c4e2a7b1d6f803e:preston-automotive';
  final Map<String, Map<String, dynamic>> _dirAttachmentCache = {};

  SharedPreferences? _prefs;
  String _customServerUrl = '';
  String _token = '';
  bool isInitialized = false;
  bool isOnlineBackend = false;
  bool isGuestMode = false;
  String lastKbSyncedAt = '';
  Timer? _kbSyncTimer;
  bool _syncingKb = false;
  bool _cloudInitialBootDone = false;
  int _cloudLastNtfyEventTime = 0;
  bool _dirInitialBootDone = false;
  int _dirLastNtfyEventTime = 0;

  bool biometricHardwareAvailable = false;
  bool biometricSystemEnrolled = false;
  String biometricStatusReason = '';
  Map<String, dynamic>? biometricEnrolledUser;

  bool get isBiometricEnrolledOnDevice =>
      biometricEnrolledUser != null &&
      (biometricEnrolledUser!['userId'] ?? '').toString().trim().isNotEmpty;

  bool get isBiometricEnabledForCurrentUser {
    if (currentUser == null || !isBiometricEnrolledOnDevice) return false;
    final bId = (biometricEnrolledUser!['userId'] ?? '').toString();
    final bEmail =
        (biometricEnrolledUser!['email'] ?? '').toString().toLowerCase();
    return bId == (currentUser!['id'] ?? '').toString() ||
        (bEmail.isNotEmpty &&
            bEmail ==
                (currentUser!['email'] ?? '').toString().toLowerCase());
  }

  Map<String, dynamic>? currentUser;
  List<Map<String, dynamic>> articles = [];
  List<Map<String, dynamic>> myPendingKbSubmissions = [];
  List<Map<String, dynamic>> myPendingKbEditSuggestions = [];
  int pendingKbApprovalCount = 0;
  int adminAlertCount = 0;
  List<Map<String, dynamic>> favorites = [];
  Map<String, dynamic> moduleProgress = {};
  List<Map<String, dynamic>> checkIns = [];
  List<Map<String, dynamic>> coachingHistory = [];
  Map<String, dynamic>? careerPath;
  List<Map<String, dynamic>> announcements = [];
  Map<String, dynamic>? managerHub;
  Map<String, dynamic>? workforceAnalytics;
  Map<String, dynamic>? adminOverview;

  // Offline / Standalone Embedded Fallback State (used on Android APK when away from LAN server)
  List<Map<String, dynamic>> _localUsers = [];
  List<Map<String, dynamic>> _localApprovedCustomKb = [];
  List<Map<String, dynamic>> _localPendingKb = [];
  List<Map<String, dynamic>> _localKbEditSuggestions = [];
  List<Map<String, dynamic>> _localKbAttachments = [];
  String _attachmentCacheDir = '';
  final Map<String, String> _memoryAttachmentDataUrls = {};
  Map<String, String> _deletedKbArticleIds = {};
  Map<String, String> _deletedKbAttachmentIds = {};
  Map<String, String> _deletedUserKeys = {};
  List<Map<String, dynamic>> _cachedServerKb = [];
  final List<Map<String, dynamic>> _localSearches = [];
  final List<Map<String, dynamic>> _localCoaching = [];
  final List<Map<String, dynamic>> _localInvites = [];
  final List<Map<String, dynamic>> _localConcerns = [];
  final List<Map<String, dynamic>> _localOutbox = [];
  String _pendingLocalOtp = '';
  String _pendingLocalUserId = '';
  String pendingPostPasswordLoginIdentifier = '';
  String pendingPostPasswordBanner = '';

  void consumePendingPostPasswordLogin() {
    pendingPostPasswordLoginIdentifier = '';
    pendingPostPasswordBanner = '';
  }

  static const List<String> prestonLocations = [
    'Preston Hyundai of Millsboro',
    'Boulevard Lincoln',
    'Boulevard Ford of Millsboro',
    'Preston Ford (Autoplex)',
    'Preston Chrysler Dodge Jeep RAM',
    'Preston Mazda',
    'Preston Nissan',
    'Preston Ford of Denton',
    'Preston Chevrolet of Aberdeen',
    'PAG Corporate & Central BDC',
  ];

  static const List<String> prestonRoles = [
    'Sales Consultant',
    'Luxury Specialist',
    'BDC Representative',
    'Service Advisor',
    'Technician / Apprentice',
    'F&I Manager',
    'Sales Manager',
    'Accounting & Deal Admin',
  ];

  static const List<String> _kbMonths = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];

  static String formatKbDate(Map<String, dynamic>? item) {
    if (item == null) return 'Feb 15, 2026';
    final existingLabel = (item['uploadedDateLabel'] ?? '').toString().trim();
    if (existingLabel.isNotEmpty) return existingLabel;
    if (item['primaryArticle'] is Map) {
      final pa = Map<String, dynamic>.from(item['primaryArticle'] as Map);
      final paLabel = (pa['uploadedDateLabel'] ?? '').toString().trim();
      if (paLabel.isNotEmpty) return paLabel;
      final paIso = (pa['updatedAt'] ??
              pa['reviewedAt'] ??
              pa['uploadedAt'] ??
              pa['createdAt'] ??
              '')
          .toString()
          .trim();
      if (paIso.isNotEmpty) return formatIsoDate(paIso);
    }
    final rawIso = (item['updatedAt'] ??
            item['reviewedAt'] ??
            item['uploadedAt'] ??
            item['createdAt'] ??
            '2026-02-15T14:00:00Z')
        .toString()
        .trim();
    return formatIsoDate(rawIso);
  }

  static String formatIsoDate(String rawIso) {
    final parsed = DateTime.tryParse(rawIso);
    if (parsed == null) {
      return rawIso.length >= 10 ? rawIso.substring(0, 10) : 'Feb 15, 2026';
    }
    final local = parsed.toLocal();
    return '${_kbMonths[local.month - 1]} ${local.day}, ${local.year}';
  }

  static String _formatClockNow() {
    final now = DateTime.now();
    final hh = now.hour.toString().padLeft(2, '0');
    final mm = now.minute.toString().padLeft(2, '0');
    final ss = now.second.toString().padLeft(2, '0');
    return '$hh:$mm:$ss';
  }

  static String formatBytesLabel(int bytes) {
    if (bytes < 1024) return '$bytes B';
    if (bytes < 1024 * 1024) {
      return '${(bytes / 1024).toStringAsFixed(1)} KB';
    }
    return '${(bytes / (1024 * 1024)).toStringAsFixed(2)} MB';
  }

  static const Map<String, List<Map<String, dynamic>>>
      builtInKbFilesByArticleId = {
    'kb-cdk-crm-basics': [
      {
        'id': 'kb-seed-att-cdk-training',
        'articleId': 'kb-cdk-crm-basics',
        'fileName': 'CDK Training.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 1875470,
        'sizeLabel': '1.79 MB',
        'staticPath': 'kb_files/CDK-Training.pdf',
        'assetPath': 'assets/kb_files/CDK-Training.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Drive KB',
        'createdAt': '2026-02-15T14:00:00Z',
      },
    ],
    'kb-vinsolutions-sop': [
      {
        'id': 'kb-seed-att-vinsolutions-sop',
        'articleId': 'kb-vinsolutions-sop',
        'fileName': 'SOP - VinSolutions App vs Desktop Operations.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 38189,
        'sizeLabel': '37.3 KB',
        'staticPath':
            'kb_files/SOP-Vin-Solutions-App-vs-Desktop-Operations.pdf',
        'assetPath':
            'assets/kb_files/SOP-Vin-Solutions-App-vs-Desktop-Operations.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Drive SOPs',
        'createdAt': '2026-03-04T14:00:00Z',
      },
    ],
    'kb-12-steps-to-sale': [
      {
        'id': 'kb-seed-att-steps-to-sale',
        'articleId': 'kb-12-steps-to-sale',
        'fileName': 'Steps To The Sale.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 2487372,
        'sizeLabel': '2.37 MB',
        'staticPath': 'kb_files/Steps-To-The-Sale.pdf',
        'assetPath': 'assets/kb_files/Steps-To-The-Sale.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Drive KB & SOPs',
        'createdAt': '2026-03-12T14:00:00Z',
      },
    ],
    'kb-call-disclosures-compliance': [
      {
        'id': 'kb-seed-att-call-disclosures',
        'articleId': 'kb-call-disclosures-compliance',
        'fileName': 'PAG Call Disclosures & Compliance Playbook.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 3018,
        'sizeLabel': '2.9 KB',
        'staticPath':
            'kb_files/PAG-Call-Disclosures-and-Compliance-Playbook.pdf',
        'assetPath':
            'assets/kb_files/PAG-Call-Disclosures-and-Compliance-Playbook.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'PAG Compliance',
        'createdAt': '2026-03-18T14:00:00Z',
      },
    ],
    'kb-no-internet-sop': [
      {
        'id': 'kb-seed-att-no-internet-sop',
        'articleId': 'kb-no-internet-sop',
        'fileName': 'SOP - No Internet at The Dealership.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 33227,
        'sizeLabel': '32.4 KB',
        'staticPath': 'kb_files/SOP-No-Internet-at-The-Dealership.pdf',
        'assetPath': 'assets/kb_files/SOP-No-Internet-at-The-Dealership.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Drive SOPs',
        'createdAt': '2026-02-20T14:00:00Z',
      },
    ],
    'kb-fqr-lead-followup': [
      {
        'id': 'kb-seed-att-lead-gen-strategies',
        'articleId': 'kb-fqr-lead-followup',
        'fileName': 'Lead Generation and Sales Conversion Strategies.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 186413,
        'sizeLabel': '182.0 KB',
        'staticPath':
            'kb_files/Lead-Generation-and-Sales-Conversion-Strategies.pdf',
        'assetPath':
            'assets/kb_files/Lead-Generation-and-Sales-Conversion-Strategies.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Drive AI Training',
        'createdAt': '2026-03-22T14:00:00Z',
      },
    ],
    'kb-fi-referrals-csi': [
      {
        'id': 'kb-seed-att-fi-csi-checklist',
        'articleId': 'kb-fi-referrals-csi',
        'fileName': 'PAG F&I Referrals & 5-Star CSI Checklist.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 2678,
        'sizeLabel': '2.6 KB',
        'staticPath': 'kb_files/PAG-FI-Referrals-and-5-Star-CSI-Checklist.pdf',
        'assetPath':
            'assets/kb_files/PAG-FI-Referrals-and-5-Star-CSI-Checklist.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Sales Playbook',
        'createdAt': '2026-03-12T14:00:00Z',
      },
      {
        'id': 'kb-seed-att-fi-steps-ref',
        'articleId': 'kb-fi-referrals-csi',
        'fileName': 'Steps To The Sale.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 2487372,
        'sizeLabel': '2.37 MB',
        'staticPath': 'kb_files/Steps-To-The-Sale.pdf',
        'assetPath': 'assets/kb_files/Steps-To-The-Sale.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Drive KB & SOPs',
        'createdAt': '2026-03-12T14:00:00Z',
      },
    ],
    'kb-gemini-custom-emails': [
      {
        'id': 'kb-seed-att-gemini-emails-sop',
        'articleId': 'kb-gemini-custom-emails',
        'fileName': 'SOP - Creating Custom Client Emails Using Gemini.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 29608,
        'sizeLabel': '28.9 KB',
        'staticPath':
            'kb_files/SOP-Creating-Custom-Client-Emails-Using-Gemini.pdf',
        'assetPath':
            'assets/kb_files/SOP-Creating-Custom-Client-Emails-Using-Gemini.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Drive SOPs',
        'createdAt': '2026-03-25T14:00:00Z',
      },
    ],
    'kb-employee-handbook': [
      {
        'id': 'kb-seed-att-employee-handbook',
        'articleId': 'kb-employee-handbook',
        'fileName': 'Preston Automotive Group Employee Handbook Guide.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 3098,
        'sizeLabel': '3.0 KB',
        'staticPath':
            'kb_files/Preston-Automotive-Group-Employee-Handbook-Guide.pdf',
        'assetPath':
            'assets/kb_files/Preston-Automotive-Group-Employee-Handbook-Guide.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'PAG People Operations',
        'createdAt': '2026-01-15T14:00:00Z',
      },
      {
        'id': 'kb-seed-att-lincoln-loaners-csv',
        'articleId': 'kb-employee-handbook',
        'fileName': 'Lincoln Loaner Vehicles Stock Numbers.csv',
        'mimeType': 'text/csv',
        'sizeBytes': 88,
        'sizeLabel': '88 B',
        'staticPath': 'kb_files/Lincoln-Loaner-Vehicles-Stock-Numbers.csv',
        'assetPath':
            'assets/kb_files/Lincoln-Loaner-Vehicles-Stock-Numbers.csv',
        'textExcerpt':
            'Lincoln Loaner Vehicles List: s196, s415, s110, t057, lm26032, DX416, lm26057, lm26086',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Drive KB',
        'createdAt': '2026-01-15T14:00:00Z',
      },
      {
        'id': 'kb-seed-att-auxiliary-lot-csv',
        'articleId': 'kb-employee-handbook',
        'fileName': 'Auxiliary Lot Cars.csv',
        'mimeType': 'text/csv',
        'sizeBytes': 26,
        'sizeLabel': '26 B',
        'staticPath': 'kb_files/Auxiliary-Lot-Cars.csv',
        'assetPath': 'assets/kb_files/Auxiliary-Lot-Cars.csv',
        'textExcerpt': 'Stock#,Date\ns452,12/11/25',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Drive KB',
        'createdAt': '2026-01-15T14:00:00Z',
      },
    ],
    'kb-code-of-conduct': [
      {
        'id': 'kb-seed-att-code-of-conduct',
        'articleId': 'kb-code-of-conduct',
        'fileName': 'PAG Code of Conduct & Ethics Charter.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 2549,
        'sizeLabel': '2.5 KB',
        'staticPath': 'kb_files/PAG-Code-of-Conduct-and-Ethics-Charter.pdf',
        'assetPath':
            'assets/kb_files/PAG-Code-of-Conduct-and-Ethics-Charter.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'PAG Executive HR & Compliance',
        'createdAt': '2026-01-15T14:00:00Z',
      },
    ],
    'kb-mentoring-pag1500': [
      {
        'id': 'kb-seed-att-mentoring-pdf',
        'articleId': 'kb-mentoring-pag1500',
        'fileName': 'Mentoring.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 2222315,
        'sizeLabel': '2.12 MB',
        'staticPath': 'kb_files/Mentoring.pdf',
        'assetPath': 'assets/kb_files/Mentoring.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Drive KB',
        'createdAt': '2026-02-10T14:00:00Z',
      },
    ],
    'kb-2027-lincoln-nautilus': [
      {
        'id': 'kb-seed-att-nautilus-guide',
        'articleId': 'kb-2027-lincoln-nautilus',
        'fileName': '2027 Lincoln Nautilus Product Information Guide.pdf',
        'mimeType': 'application/pdf',
        'sizeBytes': 2423162,
        'sizeLabel': '2.31 MB',
        'staticPath':
            'kb_files/2027-Lincoln-Nautilus-Product-Information-Guide.pdf',
        'assetPath':
            'assets/kb_files/2027-Lincoln-Nautilus-Product-Information-Guide.pdf',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Drive KB',
        'createdAt': '2026-04-02T14:00:00Z',
      },
      {
        'id': 'kb-seed-att-dx-locate-csv',
        'articleId': 'kb-2027-lincoln-nautilus',
        'fileName': 'DX Vehicle Locate Sheet Template.csv',
        'mimeType': 'text/csv',
        'sizeBytes': 175,
        'sizeLabel': '175 B',
        'staticPath': 'kb_files/DX-Vehicle-Locate-Sheet-Template.csv',
        'assetPath': 'assets/kb_files/DX-Vehicle-Locate-Sheet-Template.csv',
        'textExcerpt':
            'Guest Name,Year,Make,Model,Exterior Color,Interior Color,Trim,Notes',
        'isBuiltIn': true,
        'uploadedByName': 'Preston Drive KB',
        'createdAt': '2026-04-02T14:00:00Z',
      },
    ],
  };

  static Map<String, dynamic> _enrichWithAttachments(
    Map<String, dynamic> article,
    List<Map<String, dynamic>> extraAttachments,
  ) {
    final id = (article['id'] ?? '').toString();
    final existing = (article['attachments'] is List)
        ? List<Map<String, dynamic>>.from(
            (article['attachments'] as List).whereType<Map>())
        : <Map<String, dynamic>>[];
    final matchingExtra = extraAttachments
        .where((a) => a['articleId']?.toString() == id)
        .map((a) {
      final copy = Map<String, dynamic>.from(a);
      copy.remove('dataUrl');
      return copy;
    }).toList();
    final seedFiles = (builtInKbFilesByArticleId[id] ?? const [])
        .map((s) => Map<String, dynamic>.from(s))
        .toList();

    final seenIds = <String>{};
    final combined = <Map<String, dynamic>>[];
    for (final att in [...matchingExtra, ...existing, ...seedFiles]) {
      final attId = (att['id'] ?? '').toString();
      if (attId.isNotEmpty && seenIds.add(attId)) {
        combined.add(att);
      }
    }

    String effectiveUpdatedIso = (article['updatedAt'] ??
            article['reviewedAt'] ??
            article['uploadedAt'] ??
            article['createdAt'] ??
            '')
        .toString();
    int maxMs =
        DateTime.tryParse(effectiveUpdatedIso)?.millisecondsSinceEpoch ?? 0;
    for (final att in combined) {
      final attIso = (att['createdAt'] ?? '').toString();
      final attMs = DateTime.tryParse(attIso)?.millisecondsSinceEpoch ?? 0;
      if (attMs > maxMs) {
        maxMs = attMs;
        effectiveUpdatedIso = attIso;
      }
    }

    return {
      ...article,
      if (effectiveUpdatedIso.isNotEmpty) 'updatedAt': effectiveUpdatedIso,
      if (effectiveUpdatedIso.isNotEmpty)
        'uploadedDateLabel': formatIsoDate(effectiveUpdatedIso),
      'attachments': combined,
      'attachmentCount': combined.length,
    };
  }

  static List<Map<String, dynamic>> mergeKbArticles(
    List<Map<String, dynamic>> customArticles,
    List<Map<String, dynamic>> baseArticles, [
    List<Map<String, dynamic>> localAttachments = const [],
    Map<String, String> deletedArticleIds = const {},
  ]) {
    bool isDeleted(String id, Map<String, dynamic> item) {
      if (id.isEmpty) return false;
      final delTs = deletedArticleIds[id] ?? '';
      if (delTs.isEmpty) return false;
      final itemTs = (item['updatedAt'] ??
              item['reviewedAt'] ??
              item['uploadedAt'] ??
              item['createdAt'] ??
              '')
          .toString();
      if (itemTs.isEmpty) return true;
      return delTs.compareTo(itemTs) >= 0;
    }

    final baseIds = baseArticles
        .map((b) => (b['id'] ?? '').toString())
        .where((id) => id.isNotEmpty)
        .toSet();
    final overridesById = <String, Map<String, dynamic>>{};
    final brandNewCustom = <Map<String, dynamic>>[];

    for (final raw in customArticles) {
      final rawMap = Map<String, dynamic>.from(raw);
      final id = (rawMap['id'] ?? '').toString();
      if (id.isEmpty || isDeleted(id, rawMap)) continue;
      final c = _enrichWithAttachments(rawMap, localAttachments);
      if (baseIds.contains(id)) {
        overridesById.putIfAbsent(id, () => c);
      } else if (!overridesById.containsKey(id) &&
          !brandNewCustom.any((x) => x['id'].toString() == id)) {
        brandNewCustom.add(c);
      }
    }

    final mergedBase = <Map<String, dynamic>>[];
    for (final raw in baseArticles) {
      final b = Map<String, dynamic>.from(raw);
      final id = (b['id'] ?? '').toString();
      if (overridesById.containsKey(id)) {
        mergedBase.add(overridesById[id]!);
      } else if (!isDeleted(id, b)) {
        mergedBase.add(_enrichWithAttachments(b, localAttachments));
      }
    }

    return [...brandNewCustom, ...mergedBase];
  }

  static const List<Map<String, dynamic>> embeddedArticles = [
    {
      'id': 'kb-cdk-crm-basics',
      'title': 'CDK Modern Retail CRM: Unify Login, Adding Customers & Mobile Setup',
      'category': 'CRM & Systems',
      'section': 'sales',
      'source': 'Preston Drive KB — CDK Training.pdf (Rev 02.2026)',
      'uploadedAt': '2026-02-15T14:00:00Z',
      'updatedAt': '2026-02-15T14:00:00Z',
      'tags': ['cdk', 'crm', 'unify', 'login', 'mobile', 'zip', 'house icon', 'video'],
      'directAnswer':
          'Open launch.cdkunify.com in Chrome using your Preston SSO credentials. On mobile, install "Modern Retail CRM", enter "Unify", and sign in with your Preston email and CRM password. When adding a customer, enter Zip Code and click the Blue & White House icon, collect 2 phone numbers + email, set Vehicle of Interest, Up Type, and Source, and check In Showroom when onsite.',
      'content':
          '• Desktop: launch.cdkunify.com (Google Chrome recommended)\n• Mobile App: Modern Retail CRM -> organization "Unify"\n• CRM Video Courses: 6560, 6561, 6562 in CDK University\n• Customer Entry: Search First/Last + Phone first (Add Me = Active, New Sales = Inactive, No Match = New Customer). Click Blue & White House icon after Zip Code.',
    },
    {
      'id': 'kb-vinsolutions-sop',
      'title': 'SOP: VinSolutions — Mobile App vs. Desktop Operations',
      'category': 'CRM & Systems',
      'section': 'sales',
      'source': 'Preston Drive SOPs — VinSolutions App vs Desktop',
      'uploadedAt': '2026-02-10T14:00:00Z',
      'updatedAt': '2026-02-10T14:00:00Z',
      'tags': ['vinsolutions', 'vin', 'mobile', 'desktop', 'four square', 'binocular', 'transfer'],
      'directAnswer':
          'Use the VinSolutions mobile app to claim new leads quickly. Use the desktop website to request manager transfers for existing customers (never create duplicates on mobile!), click the binocular icon to populate State/County before a Four Square, clear "Respond to text" tasks, attach files to emails, and print deal packets.',
      'content':
          '1. Lead Transfers: Desktop only via Manager Approval.\n2. County/State Tax Check: Click the binocular icon on desktop before requesting a Four Square.\n3. Task Clearing: "Respond to text" and "cancel pending email" require desktop.\n4. Claiming Fresh Leads: Mobile app is fastest.',
    },
    {
      'id': 'kb-12-steps-to-sale',
      'title': 'Preston 12 Steps to the Sale: Meet & Greet, AutoFi, Trial Close & Delivery',
      'category': 'Sales Process',
      'section': 'sales',
      'source': 'Preston Drive SOPs — Steps To The Sale.pdf',
      'uploadedAt': '2026-02-12T14:00:00Z',
      'updatedAt': '2026-02-12T14:00:00Z',
      'tags': ['steps', 'autofi', 'trade keys', 'appraisal', 'needs assessment', 'trial close', '1-10', 'delivery', 'ddt'],
      'directAnswer':
          'Follow Preston\'s 12 Steps: (1) Meet & Greet outside with beverage & seating choice, (2) Clean CRM entry ("If it\'s not in Vin, it doesn\'t exist"), (3) NON-NEGOTIABLE: Push to AutoFi + physically bring Trade Keys, Reg, Insurance & Mileage to desk manager BEFORE vehicle selection, (4) Deep Needs Assessment, (5) Best-fit Vehicle Selection, (6) Hands-on Walk-Around Demo, (7) 1–10 Trial Close, (8) AutoFi Numbers -> Commitment, (9) Credit AFTER commitment, (10) Detail & Gas with zero dead time, (11) Organized F&I Jacket, (12) Celebration Bay Delivery with DDT, FordPass/Lincoln Way, CSI survey seed & referral ask.',
      'content':
          '• Ford = "Signature Store" | Lincoln = "Lincoln Luxury Experience"\n• Step 3 Non-Negotiable: Touch desk BEFORE lot walk even with no trade.\n• Step 7 Trial Close: "On a scale of 1–10, how close are we?"\n• Step 9 Credit: Lock at peak emotion AFTER verbal commitment.\n• Step 12 Delivery: Delivery Day Tool (DDT) + OEM App + Celebration Bay photo + 5-star CSI survey seed.',
    },
    {
      'id': 'kb-call-disclosures-compliance',
      'title': 'Required Call Disclosures, TCPA Text/Video Opt-In & DPDPA Privacy',
      'category': 'Compliance & Disclosures',
      'section': 'sales',
      'source': 'PAG Compliance & Delaware Personal Data Privacy Act (DPDPA)',
      'uploadedAt': '2026-02-05T14:00:00Z',
      'updatedAt': '2026-02-05T14:00:00Z',
      'tags': ['disclosure', 'recorded', 'call', 'phone', 'tcpa', 'sms', 'opt-in', 'compliance'],
      'directAnswer':
          'State your name, Preston dealership, and our recorded-line disclosure ("speaking on a recorded line for quality assurance") within the first 30 seconds of EVERY inbound and outbound phone call. Confirm TCPA SMS opt-in before texting or sending CRM Videos, quote transparent pricing (plus tax, tags, doc fee), and never paste SSNs or driver licenses into external AI tools.',
      'content':
          '• Inbound Script: "Thank you for calling [Store Name], this is [Name] speaking on a recorded line—how can I make your day easier?"\n• SMS/Video: Verify opt-in; message only 8:30 AM – 8:00 PM.\n• DPDPA Privacy: Protect customer PII at all times.',
    },
    {
      'id': 'kb-no-internet-sop',
      'title': 'SOP: No Internet at the Dealership — Hotspot & Tethering',
      'category': 'CRM & Systems',
      'section': 'sales',
      'source': 'Preston Drive SOPs — No Internet at The Dealership',
      'uploadedAt': '2026-01-28T14:00:00Z',
      'updatedAt': '2026-01-28T14:00:00Z',
      'tags': ['internet', 'wifi', 'outage', 'down', 'hotspot', 'tethering'],
      'directAnswer':
          'If dealership internet goes down, switch immediately to your smartphone mobile CRM over cellular data, and tether your phone to your desk PC via USB cable, Wi-Fi Mobile Hotspot, or Bluetooth tethering.',
      'content':
          '• Prepare on Day 1: Sync Chrome Password Manager & sign into mobile CRM apps.\n• Outage Continuity: USB tethering provides fastest, most stable workstation link.',
    },
    {
      'id': 'kb-fqr-lead-followup',
      'title': 'First Quality Response (FQR < 15 Minutes) & 180-Day Cadence',
      'category': 'Sales Process',
      'section': 'sales',
      'source': 'Preston AI Sales Training — Lead Generation & Conversion',
      'uploadedAt': '2026-02-18T14:00:00Z',
      'updatedAt': '2026-02-18T14:00:00Z',
      'tags': ['fqr', 'first quality response', '15 minutes', 'internet lead', 'cadence'],
      'directAnswer':
          'Respond to every internet lead with a personalized First Quality Response (FQR) in under 15 minutes answering all guest questions, confirming live availability, sharing transparent pricing context, and offering a clear two-choice test-drive CTA.',
      'content':
          '• Day 1: FQR Email (<15m), Text #1, Call #1, Video Email #2, Text #2, Call #2\n• Days 2, 3, 5, 7: Phone + Email\n• Days 10–180: Regular touchpoints through Day 180.',
    },
    {
      'id': 'kb-employee-handbook',
      'title': 'Employee Handbook: Day 1 Schedule, Dress Code, \$200 Mini & Leave',
      'category': 'Handbook & Culture',
      'section': 'culture',
      'source': 'Preston Automotive Group Employee Handbook',
      'uploadedAt': '2026-01-15T14:00:00Z',
      'updatedAt': '2026-01-15T14:00:00Z',
      'tags': ['handbook', 'dress code', 'wear', 'schedule', 'day 1', 'commission', 'mini', 'pay', '401k', 'call off', 'loaner'],
      'directAnswer':
          'Arrive at 8:30 AM on Day 1 with your Driver\'s License, I-9 IDs, and direct deposit details, asking for your Supervisor or Culture Mentor. Wear a pressed Preston polo or collared dress shirt with slacks and closed-toe shoes (elevated blazer/luxury attire at Boulevard Lincoln). Sales vouchers pay 25% of front gross with a \$200 minimum "mini" commission floor plus volume and CSI bonuses.',
      'content':
          '• Morning Huddle: 8:45 AM daily.\n• Attendance: Report any absence or shift swap at least 2 hours before shift.\n• Benefits: Health/Dental/Vision, 401(k), PTO, employee purchase/service pricing.',
    },
    {
      'id': 'kb-code-of-conduct',
      'title': 'PAG Code of Conduct, Split-Deal Ethics & Confidential Reporting',
      'category': 'Compliance & Disclosures',
      'section': 'culture',
      'source': 'Preston Integrity Charter',
      'uploadedAt': '2026-01-15T14:00:00Z',
      'updatedAt': '2026-01-15T14:00:00Z',
      'tags': ['conduct', 'ethics', 'we owe', 'skate', 'confidential', 'anonymous'],
      'directAnswer':
          'Every promise to a customer must be written on a signed We Owe. CRM lead skating is prohibited—check CRM first and coordinate transparent 50/50 splits through a desk manager. Report any workplace, safety, or ethics concern confidentially or anonymously with zero retaliation.',
      'content':
          '1. Guest Honesty & Signed We Owes\n2. Harassment-Free Dealership Floor\n3. Fair CRM Lead Protection\n4. Non-Retaliation Confidential Concern Channel',
    },
  ];

  static const List<Map<String, dynamic>> trainingModules = [
    {
      'id': 'mod-crm-training',
      'title': 'CRM Mastery: CDK Unify & VinSolutions',
      'pillar': 'CRM Training',
      'dueDay': 7,
      'summary':
          'Log into launch.cdkunify.com, configure mobile "Unify", use the Blue & White House zip lookup, and apply VinSolutions Desktop vs. Mobile rules.',
      'checklist': [
        'Sign into launch.cdkunify.com in Chrome & verify CDK University',
        'Install Modern Retail CRM ("Unify") & CRM Video (6560/6561)',
        'Practice Zip -> Blue & White House icon + 2 phones + email',
        'Review VinSolutions Desktop binocular county check before 4-Square',
      ],
    },
    {
      'id': 'mod-product-walkarounds',
      'title': 'Dynamic Product Walk-Arounds & Lifestyle Demo',
      'pillar': 'Product Walk-Arounds',
      'dueDay': 14,
      'summary':
          'Open every door, engage touchscreens, and connect vehicle features to emotional guest benefits (Ford Signature Store, Hyundai & Lincoln Luxury).',
      'checklist': [
        'Shadow 3 live walk-arounds with your Culture Mentor',
        'Connect 5 key vehicle features to lifestyle benefits',
        'Record 1 practice 60-second CRM Video walk-around',
      ],
    },
    {
      'id': 'mod-deal-shadowing',
      'title': '12-Step Deal-Process Shadowing & AutoFi',
      'pillar': 'Deal-Process Shadowing',
      'dueDay': 21,
      'summary':
          'Execute Step 3 (Push to AutoFi + Trade Keys to Manager BEFORE lot selection), Needs Assessment, and the 1–10 Trial Close.',
      'checklist': [
        'Complete Step 3 AutoFi + Trade Keys handoff before lot walk',
        'Ask all 6 core Needs Assessment questions',
        'Use Step 7 ("On a scale of 1–10, how close are we?")',
      ],
    },
    {
      'id': 'mod-fi-referrals',
      'title': 'Seamless F&I Referrals & Deal Jackets',
      'pillar': 'F&I Referrals',
      'dueDay': 25,
      'summary':
          'Plant early value seeds for the Business Manager, document signed We Owes, and deliver complete Deal Jackets.',
      'checklist': [
        'Audit a complete Deal Jacket with an F&I Manager',
        'Practice warm F&I turnover introduction',
        'Verify signed We Owe ("Nothing Promised" if none)',
      ],
    },
    {
      'id': 'mod-csi-expectations',
      'title': '5-Star CSI & Celebration Bay Delivery',
      'pillar': 'CSI Expectations',
      'dueDay': 30,
      'summary':
          'Complete Delivery Day Tool (DDT), pair FordPass / Lincoln Way / Bluelink, stage Celebration Bay photo, and seed 5-star OEM surveys.',
      'checklist': [
        'Inspect full fuel & clean detail prior to guest delivery',
        'Complete DDT + OEM connected app activation',
        'Capture Celebration Bay photo & seed 5-star CSI survey',
      ],
    },
    {
      'id': 'mod-call-disclosures',
      'title': 'Required Call Disclosures & TCPA Opt-In',
      'pillar': 'Required Call Disclosures',
      'dueDay': 5,
      'summary':
          'Deliver mandatory two-party recorded-line disclosures on every call and verify SMS/Video opt-in consent.',
      'checklist': [
        'Deliver recorded-line opener within first 30 seconds of calls',
        'Confirm SMS opt-in prior to texting or sending CRM Video',
        'Score 80+ in an AI Role-Play Call Disclosure simulation',
      ],
    },
  ];

  static const List<Map<String, dynamic>> roleplayScenarios = [
    {
      'id': 'rp-inbound-disclosure-price',
      'title': 'Inbound Phone Up: Best-Price Shopper & Call Disclosure',
      'prospectName': 'Jordan Miller',
      'prospectVehicle': '2026 Hyundai Tucson SEL',
      'openingProspectLine':
          'Hi, I\'m looking at a silver Hyundai Tucson on prestonmotor.com right now. What\'s your absolute lowest out-the-door cash price if I buy this week?',
      'rubricReminder':
          'State your name + Preston store + recorded-line disclosure right away, ask about trade/needs, and offer two test-drive times.',
    },
    {
      'id': 'rp-showroom-think-about-it',
      'title': 'Showroom Objection: "We Need to Sleep on It"',
      'prospectName': 'Dana & Chris Reynolds',
      'prospectVehicle': '2026 Ford F-150 XLT 302A',
      'openingProspectLine':
          'We really liked how the F-150 drove, but \$695 a month is steep. Let us sleep on it and check one more dealer.',
      'rubricReminder':
          'Use Step 7 ("On a scale of 1–10, how close are we on the truck itself?"), isolate payment vs. vehicle fit, and review down-payment/term options.',
    },
    {
      'id': 'rp-trade-kbb-objection',
      'title': 'Trade Friction: "KBB Says My Trade Is \$3,000 Higher"',
      'prospectName': 'Marcus Sterling',
      'prospectVehicle': '2027 Lincoln Nautilus Reserve Hybrid',
      'openingProspectLine':
          'Hold on—\$24,500 for my trade? Kelly Blue Book online said \$27,500 in Excellent condition!',
      'rubricReminder':
          'Show empathy, explain live market/reconditioning vs. KBB Excellent, highlight trade-in tax credit savings, and walk the vehicle together.',
    },
  ];

  String get effectiveApiBase {
    if (_customServerUrl.trim().isNotEmpty) {
      return _customServerUrl.trim().replaceAll(RegExp(r'/+$'), '');
    }
    if (_envApiBase.trim().isNotEmpty) {
      return _envApiBase.trim().replaceAll(RegExp(r'/+$'), '');
    }
    if (kIsWeb) {
      return Uri.base.origin;
    }
    return 'http://10.0.2.2:8080';
  }

  String get effectiveWebAppUrl {
    if (_customServerUrl.trim().isNotEmpty) {
      return _customServerUrl.trim().replaceAll(RegExp(r'/+$'), '');
    }
    if (_envApiBase.trim().isNotEmpty) {
      return _envApiBase.trim().replaceAll(RegExp(r'/+$'), '');
    }
    if (kIsWeb) {
      return Uri.base.origin;
    }
    return 'https://sending2obi-888.github.io/preston-onboarding';
  }

  String get configuredServerUrl => _customServerUrl;

  Future<void> initialize() async {
    _prefs = await SharedPreferences.getInstance();
    _customServerUrl = _prefs?.getString('pag_server_url') ?? '';
    _token = _prefs?.getString('pag_auth_token') ?? '';
    final savedBioJson = _prefs?.getString('pag_biometric_enrolled_v1') ?? '';
    if (savedBioJson.isNotEmpty) {
      try {
        final parsed = jsonDecode(savedBioJson);
        if (parsed is Map) {
          biometricEnrolledUser = Map<String, dynamic>.from(parsed);
        }
      } catch (_) {}
    }
    if (!kIsWeb) {
      try {
        final dirPath = await _filesChannel
            .invokeMethod<String>('getAttachmentCacheDir');
        if (dirPath != null && dirPath.trim().isNotEmpty) {
          _attachmentCacheDir = dirPath.trim();
        } else {
          final fallbackDir =
              Directory('${Directory.systemTemp.path}/pag_kb_attachments');
          if (!fallbackDir.existsSync()) {
            fallbackDir.createSync(recursive: true);
          }
          _attachmentCacheDir = fallbackDir.path;
        }
      } catch (_) {
        try {
          final fallbackDir =
              Directory('${Directory.systemTemp.path}/pag_kb_attachments');
          if (!fallbackDir.existsSync()) {
            fallbackDir.createSync(recursive: true);
          }
          _attachmentCacheDir = fallbackDir.path;
        } catch (_) {}
      }
    }
    _initLocalFallbackDb();

    if (!kIsWeb) {
      _filesChannel.setMethodCallHandler((call) async {
        if (call.method == 'onDeepLink') {
          final link = (call.arguments ?? '').toString();
          if (link.isNotEmpty) {
            await _handleIncomingDeepLink(link);
          }
        }
        return null;
      });
      try {
        final initLink =
            await _filesChannel.invokeMethod<String>('getInitialDeepLink');
        if (initLink != null && initLink.isNotEmpty) {
          await _handleIncomingDeepLink(initLink);
        }
      } catch (_) {}
      await refreshBiometricAvailability();
    }

    // Probe backend connectivity
    await checkBackendReachability();
    if (_token.isNotEmpty) {
      await refreshSession();
    } else {
      await syncKnowledgeBaseNow(silent: true);
    }
    _startLiveKbSyncTimer();
    isInitialized = true;
    notifyListeners();
  }

  Future<Map<String, dynamic>> refreshBiometricAvailability() async {
    if (kIsWeb) {
      biometricHardwareAvailable = false;
      biometricSystemEnrolled = false;
      biometricStatusReason = 'Use WebAuthn Passkey in browser.';
      return {
        'available': false,
        'enrolled': false,
        'reason': biometricStatusReason,
      };
    }
    try {
      final dynamic raw =
          await _filesChannel.invokeMethod('checkBiometricAvailable');
      if (raw is Map) {
        final m = Map<String, dynamic>.from(raw);
        biometricHardwareAvailable = m['available'] == true;
        biometricSystemEnrolled = m['enrolled'] == true;
        biometricStatusReason = (m['reason'] ?? '').toString();
        return m;
      }
    } catch (_) {}
    biometricHardwareAvailable = false;
    biometricSystemEnrolled = false;
    biometricStatusReason =
        'Fingerprint / Face sensor is not available on this device.';
    return {
      'available': false,
      'enrolled': false,
      'reason': biometricStatusReason,
    };
  }

  Future<void> enableBiometricForCurrentUser({bool verifyPrompt = true}) async {
    if (currentUser == null) {
      throw Exception('Please sign in first to enable Fingerprint / Face login.');
    }
    final status = await refreshBiometricAvailability();
    if (status['available'] != true) {
      throw Exception(biometricStatusReason.isNotEmpty
          ? biometricStatusReason
          : 'Fingerprint / Face hardware is not available on this device.');
    }
    if (status['enrolled'] != true) {
      throw Exception(biometricStatusReason.isNotEmpty
          ? biometricStatusReason
          : 'No Fingerprint or Face is enrolled in Android Settings yet. Add Fingerprint or Face Unlock in Settings > Security.');
    }

    if (verifyPrompt) {
      final dynamic authRaw = await _filesChannel.invokeMethod(
        'authenticateBiometric',
        {
          'title': 'Enable Fingerprint / Face Sign-In',
          'subtitle': 'Confirm biometrics for ${currentUser!['name']}',
          'description':
              'Touch the fingerprint sensor or look at the camera to link your account.',
        },
      );
      final authMap = authRaw is Map
          ? Map<String, dynamic>.from(authRaw)
          : <String, dynamic>{};
      if (authMap['ok'] != true) {
        throw Exception(
          (authMap['error'] ?? 'Fingerprint / Face confirmation cancelled.')
              .toString(),
        );
      }
    }

    final record = <String, dynamic>{
      'userId': (currentUser!['id'] ?? '').toString(),
      'name': (currentUser!['name'] ?? '').toString(),
      'email': (currentUser!['email'] ?? '').toString().toLowerCase(),
      'username': (currentUser!['username'] ?? '').toString(),
      'employeeNumber': (currentUser!['employeeNumber'] ?? '').toString(),
      'roleType': (currentUser!['roleType'] ?? 'employee').toString(),
      'enrolledAt': DateTime.now().toUtc().toIso8601String(),
    };
    biometricEnrolledUser = record;
    await _prefs?.setString('pag_biometric_enrolled_v1', jsonEncode(record));
    notifyListeners();
  }

  Future<void> disableBiometricLogin() async {
    biometricEnrolledUser = null;
    await _prefs?.remove('pag_biometric_enrolled_v1');
    notifyListeners();
  }

  Future<void> loginWithBiometrics() async {
    if (!isBiometricEnrolledOnDevice || biometricEnrolledUser == null) {
      throw Exception(
        'No account is linked to Fingerprint / Face on this phone yet. Check "Enable Fingerprint / Face Sign-In" and sign in once with your password to link it!',
      );
    }
    final status = await refreshBiometricAvailability();
    if (status['available'] != true || status['enrolled'] != true) {
      throw Exception(biometricStatusReason.isNotEmpty
          ? biometricStatusReason
          : 'Fingerprint / Face authentication is not configured in Android Settings.');
    }

    final enrolled = biometricEnrolledUser!;
    final displayName = (enrolled['name'] ?? enrolled['email'] ?? 'Account').toString();
    final dynamic authRaw = await _filesChannel.invokeMethod(
      'authenticateBiometric',
      {
        'title': 'Preston Onboarding Sign In',
        'subtitle': 'Sign in as $displayName',
        'description': 'Authenticate using your Fingerprint or Face',
      },
    );
    final authMap =
        authRaw is Map ? Map<String, dynamic>.from(authRaw) : <String, dynamic>{};
    if (authMap['ok'] != true) {
      if (authMap['cancelled'] == true) {
        return;
      }
      throw Exception(
        (authMap['error'] ?? 'Fingerprint / Face authentication failed.')
            .toString(),
      );
    }

    // Pull latest Cloud Directory so role/email/deletion tombstones are 100% up to date
    await _pullAndMergeCloudDirectory(fullSync: true);

    final targetId = (enrolled['userId'] ?? '').toString();
    final targetEmail = (enrolled['email'] ?? '').toString().toLowerCase();
    final targetUname = (enrolled['username'] ?? '').toString().toLowerCase();
    final targetEmp = (enrolled['employeeNumber'] ?? '').toString();

    Map<String, dynamic>? matched;
    for (final u in _localUsers) {
      if (targetId.isNotEmpty && (u['id'] ?? '').toString() == targetId) {
        matched = u;
        break;
      }
    }
    matched ??= _localUsers.cast<Map<String, dynamic>?>().firstWhere(
          (u) =>
              u != null &&
              ((targetEmail.isNotEmpty &&
                      (u['email'] ?? '').toString().toLowerCase() ==
                          targetEmail) ||
                  (targetUname.isNotEmpty &&
                      (u['username'] ?? '').toString().toLowerCase() ==
                          targetUname) ||
                  (targetEmp.isNotEmpty &&
                      _employeeNumbersMatch(
                          (u['employeeNumber'] ?? '').toString(), targetEmp))),
          orElse: () => null,
        );

    if (matched == null || matched['status'] != 'active') {
      await disableBiometricLogin();
      throw Exception(
          'The account linked to Fingerprint / Face is no longer active. Please sign in with your password.');
    }

    await _setSessionToken('local-session:${matched['id']}');
  }

  Future<bool> openExternalUrl(String url) async {
    final trimmed = url.trim();
    if (trimmed.isEmpty) return false;
    if (kIsWeb) return false;
    try {
      final ok = await _filesChannel.invokeMethod<bool>(
        'openExternalUrl',
        {'url': trimmed},
      );
      return ok == true;
    } catch (_) {
      return false;
    }
  }

  Future<void> _handleIncomingDeepLink(String rawLink) async {
    final uri = Uri.tryParse(rawLink);
    if (uri == null) return;
    final syncParam = uri.queryParameters['sync'] ?? '';
    if (syncParam.isEmpty) return;

    Map<String, dynamic>? decoded;
    try {
      final normalized = base64Url.normalize(syncParam);
      final jsonStr = utf8.decode(base64Url.decode(normalized));
      final parsed = jsonDecode(jsonStr);
      if (parsed is Map) {
        decoded = Map<String, dynamic>.from(parsed);
      }
    } catch (_) {
      return;
    }
    if (decoded == null || decoded['t'] != 'pwd_ready') return;

    final name = (decoded['name'] ?? '').toString().trim();
    final username = (decoded['username'] ?? '').toString().trim();
    final email = (decoded['email'] ?? '').toString().trim().toLowerCase();
    final empNo = (decoded['empNo'] ?? '').toString().trim();
    final phone = (decoded['phone'] ?? '').toString().trim();
    final pwHash = (decoded['pwHash'] ?? '').toString().trim();
    final isAdminAccount = decoded['roleType']?.toString() == 'admin';
    if (email.isEmpty || empNo.isEmpty || pwHash.isEmpty) return;

    final existingIdx = _localUsers.indexWhere(
      (u) =>
          (u['email'] ?? '').toString().trim().toLowerCase() == email ||
          (username.isNotEmpty &&
              (u['username'] ?? '').toString().trim().toLowerCase() ==
                  username.toLowerCase()) ||
          _employeeNumbersMatch(
              (u['employeeNumber'] ?? '').toString(), empNo),
    );
    final nowIso = DateTime.now().toUtc().toIso8601String();
    Map<String, dynamic> syncedRecord;
    if (existingIdx >= 0) {
      _localUsers[existingIdx]['passwordHash'] = pwHash;
      _localUsers[existingIdx]['password'] = '';
      if (username.isNotEmpty) {
        _localUsers[existingIdx]['username'] = username;
      }
      if (isAdminAccount) {
        _localUsers[existingIdx]['roleType'] = 'admin';
        _localUsers[existingIdx]['onboardingCompleted'] = true;
      }
      if (phone.isNotEmpty) {
        _localUsers[existingIdx]['phone'] = phone;
      }
      _localUsers[existingIdx]['status'] = 'active';
      _localUsers[existingIdx]['cloudSyncedUser'] = true;
      _localUsers[existingIdx]['updatedAt'] = nowIso;
      syncedRecord = _localUsers[existingIdx];
    } else {
      syncedRecord = {
        'id': (decoded['id'] ?? 'u-${DateTime.now().millisecondsSinceEpoch}')
            .toString(),
        'name': name.isNotEmpty ? name : (username.isNotEmpty ? username : email),
        'username': username,
        'email': email,
        'employeeNumber': empNo,
        'password': '',
        'passwordHash': pwHash,
        'phone': phone,
        'twoFactorEnabled': true,
        'roleType': isAdminAccount ? 'admin' : 'employee',
        'jobRole': (decoded['role'] ??
                (isAdminAccount
                    ? 'Platform Administrator'
                    : 'Sales Consultant'))
            .toString(),
        'location': (decoded['loc'] ??
                (isAdminAccount
                    ? 'PAG Corporate & Central BDC'
                    : 'Preston Hyundai of Millsboro'))
            .toString(),
        'startDate': '',
        'soldCarsBefore': false,
        'soldWhere': '',
        'soldAtPrestonBefore': false,
        'supervisorName': (decoded['supName'] ?? 'Theresa Whalen').toString(),
        'assignedMentorName':
            (decoded['mentorName'] ?? 'Theresa Whalen').toString(),
        'assignedMentorEmail':
            (decoded['mentorEmail'] ?? 'twhalen@prestonmotor.com').toString(),
        'status': 'active',
        'onboardingCompleted': isAdminAccount,
        'cloudSyncedUser': true,
        'createdAt': nowIso,
        'updatedAt': nowIso,
        'systemAccess': <String, dynamic>{},
        'certifications': <String>[],
      };
      _localUsers.insert(0, syncedRecord);
    }
    _saveLocalState();
    unawaited(_pushDirectoryDeltaToCloud(users: [syncedRecord]));

    // Sign out any existing session so the app opens directly onto the Sign In screen
    isGuestMode = false;
    _token = '';
    currentUser = null;
    await _prefs?.remove('pag_auth_token');

    final displayIdent =
        username.isNotEmpty ? username : (name.isNotEmpty ? name : email);
    pendingPostPasswordLoginIdentifier = displayIdent;
    pendingPostPasswordBanner = isAdminAccount
        ? 'Administrator account ready for $displayIdent! Sign in below with your username ("$displayIdent") and password.'
        : 'Password created for $displayIdent! Sign in below with your username ("$displayIdent") or email ("$email") and new password.';
    notifyListeners();
  }

  void _startLiveKbSyncTimer() {
    _kbSyncTimer?.cancel();
    _kbSyncTimer = Timer.periodic(const Duration(seconds: 25), (_) {
      syncKnowledgeBaseNow(silent: true);
    });
  }

  Future<void> setCustomServerUrl(String url) async {
    _customServerUrl = url.trim();
    await _prefs?.setString('pag_server_url', _customServerUrl);
    await checkBackendReachability();
    await syncKnowledgeBaseNow(silent: true);
    notifyListeners();
  }

  Future<bool> checkBackendReachability() async {
    try {
      final uri = Uri.parse('$effectiveApiBase/api/health');
      final resp = await http.get(uri).timeout(const Duration(seconds: 3));
      isOnlineBackend = resp.statusCode == 200;
    } catch (_) {
      isOnlineBackend = false;
    }
    return isOnlineBackend;
  }

  void _initLocalFallbackDb() {
    final savedDelUsers = _prefs?.getString('pag_deleted_user_keys_v1');
    if (savedDelUsers != null) {
      try {
        _deletedUserKeys =
            Map<String, String>.from(jsonDecode(savedDelUsers) as Map);
      } catch (_) {
        _deletedUserKeys = {};
      }
    }
    final savedInvites = _prefs?.getString('pag_local_invites_v1');
    if (savedInvites != null) {
      try {
        _localInvites
          ..clear()
          ..addAll(List<Map<String, dynamic>>.from(jsonDecode(savedInvites)));
      } catch (_) {}
    }

    final savedUsers = _prefs?.getString('pag_local_users_v1');
    if (savedUsers != null) {
      _localUsers = List<Map<String, dynamic>>.from(jsonDecode(savedUsers));
      final appliedRev = _prefs?.getInt('pag_admin_8886_rev') ?? 0;
      if (appliedRev < _admin8886HashRev) {
        final adminIdx = _localUsers.indexWhere(
          (u) =>
              _employeeNumbersMatch(
                  (u['employeeNumber'] ?? '').toString(), '8886') ||
              (u['name'] ?? '').toString().trim().toLowerCase() ==
                  'obi onyeador',
        );
        if (adminIdx >= 0) {
          _localUsers[adminIdx]['name'] = 'Obi Onyeador';
          _localUsers[adminIdx]['employeeNumber'] = '8886';
          _localUsers[adminIdx]['roleType'] = 'admin';
          _localUsers[adminIdx]['status'] = 'active';
          _localUsers[adminIdx]['onboardingCompleted'] = true;
          _localUsers[adminIdx]['passwordHash'] = _defaultAdmin8886PwHash;
          _localUsers[adminIdx]['password'] = _envAdminPassword;
          if (_envAdminEmail.isNotEmpty) {
            _localUsers[adminIdx]['email'] = _envAdminEmail.toLowerCase();
          }
          if (_envAdminPhone.isNotEmpty) {
            _localUsers[adminIdx]['phone'] = _envAdminPhone;
          }
        } else {
          _localUsers.insert(0, {
            'id': 'u-admin-8886',
            'name': 'Obi Onyeador',
            'email': _envAdminEmail.toLowerCase(),
            'employeeNumber': '8886',
            'password': _envAdminPassword,
            'passwordHash': _defaultAdmin8886PwHash,
            'phone': _envAdminPhone,
            'twoFactorEnabled': true,
            'roleType': 'admin',
            'jobRole': 'Chief AI Officer & Platform Admin',
            'location': 'Preston Hyundai of Millsboro',
            'startDate': '2024-05-15',
            'soldCarsBefore': true,
            'soldWhere': 'Boulevard Lincoln & Preston Hyundai',
            'soldAtPrestonBefore': true,
            'supervisorName': 'PAG Executive Leadership',
            'assignedMentorName': 'Executive Peer Group',
            'status': 'active',
            'onboardingCompleted': true,
            'systemAccess': {
              'crm': {'label': 'CDK Modern Retail CRM & VinSolutions', 'status': 'Provisioned'},
              'dms': {'label': 'CDK Drive / Dealertrack / AutoFi', 'status': 'Provisioned'},
              'dialer': {'label': 'PAG Cloud Sales Dialer', 'status': 'Active'},
              'callRecording': {'label': 'Recorded-Line QA', 'status': 'Active'},
            },
            'certifications': ['Google AI Professional', 'Lincoln Luxury Specialist'],
          });
        }
        _prefs?.setInt('pag_admin_8886_rev', _admin8886HashRev);
        _saveLocalState();
      }
    } else {
      final fallbackMgrPw = _envDemoManagerPw.isNotEmpty
          ? _envDemoManagerPw
          : 'PAG-${100000 + Random().nextInt(899999)}!';
      final fallbackEmpPw = _envDemoEmployeePw.isNotEmpty
          ? _envDemoEmployeePw
          : 'PAG-${100000 + Random().nextInt(899999)}!';

      _localUsers = [
        {
          'id': 'u-admin-$_envAdminEmpNo',
          'name': _envAdminName,
          'email': _envAdminEmail.toLowerCase(),
          'employeeNumber': _envAdminEmpNo,
          'password': _envAdminPassword,
          'passwordHash': _defaultAdmin8886PwHash,
          'phone': _envAdminPhone,
          'twoFactorEnabled': true,
          'roleType': 'admin',
          'jobRole': 'Chief AI Officer & Platform Admin',
          'location': 'Preston Hyundai of Millsboro',
          'startDate': '2024-05-15',
          'soldCarsBefore': true,
          'soldWhere': 'Boulevard Lincoln & Preston Hyundai',
          'soldAtPrestonBefore': true,
          'supervisorName': 'PAG Executive Leadership',
          'assignedMentorName': 'Executive Peer Group',
          'status': 'active',
          'onboardingCompleted': true,
          'systemAccess': {
            'crm': {'label': 'CDK Modern Retail CRM & VinSolutions', 'status': 'Provisioned'},
            'dms': {'label': 'CDK Drive / Dealertrack / AutoFi', 'status': 'Provisioned'},
            'dialer': {'label': 'PAG Cloud Sales Dialer', 'status': 'Active'},
            'callRecording': {'label': 'Recorded-Line QA', 'status': 'Active'},
          },
          'certifications': ['Google AI Professional', 'Lincoln Luxury Specialist'],
        },
        {
          'id': 'u-theresa-4102',
          'name': 'Theresa Whalen',
          'email': 'twhalen@prestonmotor.com',
          'employeeNumber': '4102',
          'password': fallbackMgrPw,
          'phone': '(302) 555-4102',
          'twoFactorEnabled': true,
          'roleType': 'manager',
          'jobRole': 'Sales Manager',
          'location': 'Preston Hyundai of Millsboro',
          'startDate': '2021-03-10',
          'soldCarsBefore': true,
          'soldWhere': 'Preston Automotive Group',
          'soldAtPrestonBefore': true,
          'supervisorName': 'PAG Executive Leadership',
          'assignedMentorName': _envAdminName,
          'status': 'active',
          'onboardingCompleted': true,
          'systemAccess': {
            'crm': {'label': 'CDK Modern Retail CRM & VinSolutions', 'status': 'Provisioned'},
            'dms': {'label': 'CDK Drive / Dealertrack', 'status': 'Provisioned'},
          },
          'certifications': ['Hyundai Sales Leadership'],
        },
        {
          'id': 'u-alex-9201',
          'name': 'Alex Rivera',
          'email': 'alex.rivera@prestonmotor.com',
          'employeeNumber': '9201',
          'password': '',
          'phone': '(302) 555-9201',
          'twoFactorEnabled': true,
          'roleType': 'employee',
          'jobRole': 'Sales Consultant',
          'location': 'Preston Hyundai of Millsboro',
          'startDate': '',
          'soldCarsBefore': false,
          'soldWhere': '',
          'soldAtPrestonBefore': false,
          'supervisorName': 'Theresa Whalen',
          'assignedMentorName': 'Theresa Whalen',
          'status': 'pending_claim',
          'onboardingCompleted': false,
          'systemAccess': {},
          'certifications': [],
        },
        {
          'id': 'u-kayla-9088',
          'name': 'Kayla Bennett',
          'email': 'kayla.bennett@prestonmotor.com',
          'employeeNumber': '9088',
          'password': fallbackEmpPw,
          'phone': '(302) 555-9088',
          'twoFactorEnabled': true,
          'roleType': 'employee',
          'jobRole': 'Sales Consultant',
          'location': 'Preston Hyundai of Millsboro',
          'startDate': '2026-09-25',
          'soldCarsBefore': false,
          'soldWhere': '',
          'soldAtPrestonBefore': false,
          'supervisorName': 'Theresa Whalen',
          'assignedMentorName': 'Theresa Whalen',
          'status': 'active',
          'onboardingCompleted': true,
          'systemAccess': {
            'crm': {'label': 'CDK Modern Retail CRM & VinSolutions', 'status': 'Provisioned'},
            'dms': {'label': 'CDK Drive / Dealertrack / AutoFi', 'status': 'Provisioned'},
            'dialer': {'label': 'PAG Cloud Sales Dialer', 'status': 'Active'},
            'callRecording': {'label': 'Recorded-Line QA', 'status': 'Active'},
          },
          'certifications': ['Hyundai Brand Certified'],
        },
      ];
      _prefs?.setInt('pag_admin_8886_rev', _admin8886HashRev);
      _saveLocalState();
    }

    final savedApprovedKb = _prefs?.getString('pag_local_approved_kb_v1');
    if (savedApprovedKb != null) {
      _localApprovedCustomKb =
          List<Map<String, dynamic>>.from(jsonDecode(savedApprovedKb));
    }
    final savedPendingKb = _prefs?.getString('pag_local_pending_kb_v1');
    if (savedPendingKb != null) {
      _localPendingKb =
          List<Map<String, dynamic>>.from(jsonDecode(savedPendingKb));
    }
    final savedKbEdits = _prefs?.getString('pag_local_kb_edit_suggestions_v1');
    if (savedKbEdits != null) {
      _localKbEditSuggestions =
          List<Map<String, dynamic>>.from(jsonDecode(savedKbEdits));
    }
    final savedKbAttachments = _prefs?.getString('pag_local_kb_attachments_v1');
    if (savedKbAttachments != null) {
      _localKbAttachments =
          List<Map<String, dynamic>>.from(jsonDecode(savedKbAttachments));
      for (final att in _localKbAttachments) {
        final id = (att['id'] ?? '').toString();
        final existingDataUrl = (att['dataUrl'] ?? '').toString();
        if (id.isNotEmpty && existingDataUrl.length > 90000) {
          _cacheLocalAttachmentDataUrl(id, existingDataUrl);
          att.remove('dataUrl');
        }
      }
    }
    final savedDelArt = _prefs?.getString('pag_deleted_kb_articles_v1');
    if (savedDelArt != null) {
      _deletedKbArticleIds =
          Map<String, String>.from(jsonDecode(savedDelArt) as Map);
    }
    final savedDelAtt = _prefs?.getString('pag_deleted_kb_attachments_v1');
    if (savedDelAtt != null) {
      _deletedKbAttachmentIds =
          Map<String, String>.from(jsonDecode(savedDelAtt) as Map);
    }
    final savedCachedServerKb = _prefs?.getString('pag_cached_server_kb_v1');
    if (savedCachedServerKb != null) {
      _cachedServerKb =
          List<Map<String, dynamic>>.from(jsonDecode(savedCachedServerKb));
    }
    final savedConcerns = _prefs?.getString('pag_local_concerns_v1');
    if (savedConcerns != null) {
      _localConcerns
        ..clear()
        ..addAll(List<Map<String, dynamic>>.from(jsonDecode(savedConcerns)));
    }
    final savedGuestFavs = _prefs?.getString('pag_guest_favorites_v1');
    if (savedGuestFavs != null && _token.isEmpty) {
      favorites = List<Map<String, dynamic>>.from(jsonDecode(savedGuestFavs));
    }
    final savedOutbox = _prefs?.getString('pag_local_outbox_v1');
    if (savedOutbox != null) {
      _localOutbox
        ..clear()
        ..addAll(List<Map<String, dynamic>>.from(jsonDecode(savedOutbox)));
    }

    _rebuildOfflineArticles();
    lastKbSyncedAt = _formatClockNow();
    announcements = [
      {
        'id': 'ann-1',
        'title': 'PAG 1500 Initiative: Teamwork for Community Impact',
        'category': 'Culture & Community',
        'locationScope': 'All Preston Locations',
        'body':
            'Daily social content drops right after morning huddle! Internal competition winnings go directly to Delmarva charities supporting veterans, first responders, and youth (#PAG1500).',
        'authorName': 'Obi Onyeador & Theresa Whalen',
      },
      {
        'id': 'ann-2',
        'title': 'CDK Modern Retail CRM ("Unify") & Recorded-Line Disclosures',
        'category': 'Systems & Compliance',
        'locationScope': 'All Preston Locations',
        'body':
            'Verify desktop SSO at launch.cdkunify.com, sign into mobile under "Unify", and practice two-party recorded-line disclosures in the AI Role-Play tab.',
        'authorName': 'Obi Onyeador',
      },
    ];
  }

  String _diskCachePathForAttachmentId(String attId) {
    if (_attachmentCacheDir.isEmpty) return '';
    final safeId = attId.replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '');
    if (safeId.isEmpty) return '';
    return '$_attachmentCacheDir/$safeId.bin';
  }

  void _cacheLocalAttachmentDataUrl(String attId, String dataUrl) {
    if (attId.isEmpty || dataUrl.isEmpty) return;
    _memoryAttachmentDataUrls[attId] = dataUrl;
    if (kIsWeb || _attachmentCacheDir.isEmpty) return;
    try {
      var b64 = dataUrl.trim();
      if (b64.startsWith('data:')) {
        final commaIdx = b64.indexOf(',');
        if (commaIdx < 0) return;
        b64 = b64.substring(commaIdx + 1);
      }
      b64 = b64.replaceAll(RegExp(r'\s+'), '');
      if (b64.isEmpty) return;
      final bytes = base64Decode(b64);
      final filePath = _diskCachePathForAttachmentId(attId);
      if (filePath.isNotEmpty) {
        File(filePath).writeAsBytesSync(bytes, flush: true);
      }
    } catch (_) {}
  }

  String _readLocalAttachmentDataUrl(Map<String, dynamic> att) {
    final attId = (att['id'] ?? '').toString();
    final direct = (att['dataUrl'] ?? '').toString();
    if (direct.isNotEmpty) return direct;
    if (attId.isNotEmpty) {
      final mem = _memoryAttachmentDataUrls[attId];
      if (mem != null && mem.isNotEmpty) return mem;
      if (!kIsWeb && _attachmentCacheDir.isNotEmpty) {
        try {
          final filePath = _diskCachePathForAttachmentId(attId);
          if (filePath.isNotEmpty) {
            final f = File(filePath);
            if (f.existsSync()) {
              final bytes = f.readAsBytesSync();
              if (bytes.isNotEmpty) {
                final mime =
                    (att['mimeType'] ?? 'application/octet-stream').toString();
                final built = 'data:$mime;base64,${base64Encode(bytes)}';
                _memoryAttachmentDataUrls[attId] = built;
                return built;
              }
            }
          }
        } catch (_) {}
      }
    }
    return (att['inlineDataUrl'] ?? '').toString();
  }

  void _deleteLocalCachedAttachmentFile(String attId) {
    _memoryAttachmentDataUrls.remove(attId);
    if (kIsWeb || _attachmentCacheDir.isEmpty) return;
    try {
      final filePath = _diskCachePathForAttachmentId(attId);
      if (filePath.isNotEmpty) {
        final f = File(filePath);
        if (f.existsSync()) f.deleteSync();
      }
    } catch (_) {}
  }

  void _rebuildOfflineArticles() {
    articles = _cachedServerKb.isNotEmpty
        ? mergeKbArticles(_localApprovedCustomKb, _cachedServerKb,
            _localKbAttachments, _deletedKbArticleIds)
        : mergeKbArticles(_localApprovedCustomKb, embeddedArticles,
            _localKbAttachments, _deletedKbArticleIds);
    for (var i = 0; i < _localPendingKb.length; i++) {
      _localPendingKb[i] =
          _enrichWithAttachments(_localPendingKb[i], _localKbAttachments);
    }
  }

  void _saveLocalState() {
    _prefs?.setString('pag_local_users_v1', jsonEncode(_localUsers));
    _prefs?.setString(
        'pag_deleted_user_keys_v1', jsonEncode(_deletedUserKeys));
    _prefs?.setString('pag_local_invites_v1', jsonEncode(_localInvites));
    _prefs?.setString(
        'pag_local_approved_kb_v1', jsonEncode(_localApprovedCustomKb));
    _prefs?.setString(
        'pag_local_pending_kb_v1', jsonEncode(_localPendingKb));
    _prefs?.setString('pag_local_kb_edit_suggestions_v1',
        jsonEncode(_localKbEditSuggestions));
    final compactAttachments = _localKbAttachments.map((att) {
      final id = (att['id'] ?? '').toString();
      final dataUrl = (att['dataUrl'] ?? '').toString();
      if (id.isNotEmpty && dataUrl.length > 90000 && !kIsWeb) {
        _cacheLocalAttachmentDataUrl(id, dataUrl);
        final slim = Map<String, dynamic>.from(att)..remove('dataUrl');
        return slim;
      }
      return att;
    }).toList();
    _prefs?.setString(
        'pag_local_kb_attachments_v1', jsonEncode(compactAttachments));
    _prefs?.setString(
        'pag_deleted_kb_articles_v1', jsonEncode(_deletedKbArticleIds));
    _prefs?.setString(
        'pag_deleted_kb_attachments_v1', jsonEncode(_deletedKbAttachmentIds));
    _prefs?.setString('pag_local_concerns_v1', jsonEncode(_localConcerns));
    _prefs?.setString('pag_local_outbox_v1', jsonEncode(_localOutbox));
  }

  Future<Map<String, dynamic>> _apiCall(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? body,
    Duration timeout = const Duration(seconds: 12),
  }) async {
    final uri = Uri.parse('$effectiveApiBase$path');
    final headers = <String, String>{'Content-Type': 'application/json'};
    if (_token.isNotEmpty) headers['Authorization'] = 'Bearer $_token';

    late http.Response resp;
    if (method == 'POST') {
      resp = await http
          .post(uri, headers: headers, body: jsonEncode(body ?? {}))
          .timeout(timeout);
    } else if (method == 'PATCH') {
      resp = await http
          .patch(uri, headers: headers, body: jsonEncode(body ?? {}))
          .timeout(timeout);
    } else if (method == 'DELETE') {
      resp = await http
          .delete(uri, headers: headers)
          .timeout(timeout);
    } else {
      resp = await http
          .get(uri, headers: headers)
          .timeout(timeout);
    }

    final decoded = resp.body.isNotEmpty
        ? jsonDecode(resp.body) as Map<String, dynamic>
        : <String, dynamic>{};
    if (resp.statusCode >= 400) {
      throw Exception(decoded['error'] ?? 'Request failed (${resp.statusCode})');
    }
    return decoded;
  }

  // =========================================================
  // AUTH & 2FA & NEW EMPLOYEE PASSWORD EMAIL FLOW
  // =========================================================
  String _normalizeEmployeeNumber(String raw) {
    var s = raw.trim().toLowerCase();
    s = s.replaceFirst(RegExp(r'^(?:employee|emp)\b[\s.#:-]*'), '');
    s = s.replaceFirst(RegExp(r'^(?:number|num|no|id)\b[\s.#:-]*'), '');
    s = s.replaceFirst(RegExp(r'^[#:\s-]+'), '').replaceAll(RegExp(r'\s+'), '');
    return s;
  }

  bool _employeeNumbersMatch(String a, String b) {
    final na = _normalizeEmployeeNumber(a);
    final nb = _normalizeEmployeeNumber(b);
    if (na.isEmpty || nb.isEmpty) return false;
    if (na == nb) return true;
    final digitsOnly = RegExp(r'^\d+$');
    if (digitsOnly.hasMatch(na) && digitsOnly.hasMatch(nb)) {
      final sa = na.replaceFirst(RegExp(r'^0+'), '');
      final sb = nb.replaceFirst(RegExp(r'^0+'), '');
      return (sa.isEmpty ? '0' : sa) == (sb.isEmpty ? '0' : sb);
    }
    return false;
  }

  String _compactAlnum(String val) =>
      val.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]'), '');

  bool _matchesUserIdentifier(Map<String, dynamic> u, String rawIdentifier) {
    final ident = rawIdentifier.trim().toLowerCase();
    if (ident.isEmpty) return false;
    final username = (u['username'] ?? '').toString().trim().toLowerCase();
    final email = (u['email'] ?? '').toString().trim().toLowerCase();
    final name = (u['name'] ?? '').toString().trim().toLowerCase();
    if ((username.isNotEmpty && username == ident) ||
        email == ident ||
        name == ident) {
      return true;
    }
    final identCompact = _compactAlnum(ident);
    if (username.isNotEmpty &&
        identCompact.length >= 2 &&
        _compactAlnum(username) == identCompact) {
      return true;
    }
    if (identCompact.length >= 2 && _compactAlnum(name) == identCompact) {
      return true;
    }
    if (!ident.contains('@') && email.contains('@')) {
      final local = email.split('@').first;
      if (local == ident) return true;
      if (identCompact.length >= 2 && _compactAlnum(local) == identCompact) {
        return true;
      }
    }
    return false;
  }

  List<Map<String, dynamic>> _findAllLocalUsersByIdentifier(
      String rawIdentifier) {
    final clean = rawIdentifier.trim();
    if (clean.isEmpty) return [];
    final lower = clean.toLowerCase();
    final compact = _compactAlnum(clean);
    final seenIds = <String>{};
    final matches = <Map<String, dynamic>>[];

    void pushMatch(Map<String, dynamic> u) {
      final id = (u['id'] ?? '').toString();
      if (id.isNotEmpty && seenIds.add(id)) {
        matches.add(u);
      }
    }

    for (final u in _localUsers) {
      if ((u['email'] ?? '').toString().trim().toLowerCase() == lower) {
        pushMatch(u);
      }
    }
    for (final u in _localUsers) {
      final uname = (u['username'] ?? '').toString().trim().toLowerCase();
      if (uname.isNotEmpty && uname == lower) pushMatch(u);
    }
    if (lower.contains('@')) {
      final emailHash = sha256Hex(lower);
      if (_admin8886AltEmailSha256.contains(emailHash)) {
        for (final u in _localUsers) {
          if (_employeeNumbersMatch(
              (u['employeeNumber'] ?? '').toString(), '8886')) {
            pushMatch(u);
          }
        }
      }
    }
    for (final u in _localUsers) {
      if ((u['name'] ?? '').toString().trim().toLowerCase() == lower) {
        pushMatch(u);
      }
    }
    for (final u in _localUsers) {
      if (_employeeNumbersMatch(
          (u['employeeNumber'] ?? '').toString(), clean)) {
        pushMatch(u);
      }
    }
    if (compact.length >= 2) {
      for (final u in _localUsers) {
        final uname = (u['username'] ?? '').toString();
        if (uname.isNotEmpty && _compactAlnum(uname) == compact) pushMatch(u);
      }
      for (final u in _localUsers) {
        if (_compactAlnum((u['name'] ?? '').toString()) == compact) {
          pushMatch(u);
        }
      }
    }
    if (!lower.contains('@')) {
      for (final u in _localUsers) {
        final em = (u['email'] ?? '').toString().trim().toLowerCase();
        if (em.contains('@')) {
          final local = em.split('@').first;
          if (local == lower ||
              (compact.length >= 2 && _compactAlnum(local) == compact)) {
            pushMatch(u);
          }
        }
        final un = (u['username'] ?? '').toString().trim().toLowerCase();
        if (un.contains('@')) {
          final unLocal = un.split('@').first;
          if (unLocal == lower ||
              (compact.length >= 2 && _compactAlnum(unLocal) == compact)) {
            pushMatch(u);
          }
        }
      }
    }
    return matches;
  }

  Map<String, dynamic>? _findLocalUserByIdentifier(String rawIdentifier) {
    final list = _findAllLocalUsersByIdentifier(rawIdentifier);
    return list.isNotEmpty ? list.first : null;
  }

  Map<String, dynamic>? _findLocalUserByIdentifierAndEmpNo(
      String rawIdentifier, String rawEmpNo) {
    final cleanIdent = rawIdentifier.trim();
    final cleanEmp = rawEmpNo.trim();
    if (cleanIdent.isEmpty || cleanEmp.isEmpty) return null;

    for (final u in _localUsers) {
      if (_matchesUserIdentifier(u, cleanIdent) &&
          _employeeNumbersMatch(
              (u['employeeNumber'] ?? '').toString(), cleanEmp)) {
        return u;
      }
    }
    return null;
  }

  @visibleForTesting
  static String sha256Hex(String input) {
    return sha256.convert(utf8.encode(input)).toString().toLowerCase();
  }

  static List<int> _sha256Bytes(List<int> input) {
    return sha256.convert(input).bytes;
  }

  static String _bytesToHex(List<int> bytes) {
    final sb = StringBuffer();
    for (final b in bytes) {
      sb.write((b & 0xff).toRadixString(16).padLeft(2, '0'));
    }
    return sb.toString();
  }

  static List<int>? _hexToBytes(String hex) {
    final clean = hex.trim();
    if (clean.isEmpty ||
        clean.length.isOdd ||
        !RegExp(r'^[0-9a-fA-F]+$').hasMatch(clean)) {
      return null;
    }
    final out = <int>[];
    for (var i = 0; i < clean.length; i += 2) {
      out.add(int.parse(clean.substring(i, i + 2), radix: 16));
    }
    return out;
  }

  static List<int> _xorWithKeystream(
      List<int> keyBytes, List<int> nonceBytes, List<int> inputBytes) {
    final out = List<int>.filled(inputBytes.length, 0);
    final blockCount = (inputBytes.length + 31) ~/ 32;
    for (var blk = 0; blk < blockCount; blk++) {
      final blkBytes = <int>[
        (blk >> 24) & 0xff,
        (blk >> 16) & 0xff,
        (blk >> 8) & 0xff,
        blk & 0xff,
      ];
      final ks = _sha256Bytes(<int>[...keyBytes, ...nonceBytes, ...blkBytes]);
      final start = blk * 32;
      final end = min(start + 32, inputBytes.length);
      for (var i = start; i < end; i++) {
        out[i] = (inputBytes[i] ^ ks[i - start]) & 0xff;
      }
    }
    return out;
  }

  @visibleForTesting
  static String sealDirectoryPayload(Map<String, dynamic> payloadObj) {
    final keyBytes = _sha256Bytes(utf8.encode(_dirSealDomainPhrase));
    final rng = Random.secure();
    final nonceBytes = List<int>.generate(16, (_) => rng.nextInt(256));
    final plainBytes = utf8.encode(jsonEncode(payloadObj));
    final cipherBytes = _xorWithKeystream(keyBytes, nonceBytes, plainBytes);
    final macPrefix = utf8.encode('mac:');
    final macBytes = _sha256Bytes(
        <int>[...keyBytes, ...macPrefix, ...nonceBytes, ...cipherBytes]);
    return 'v1:${_bytesToHex(nonceBytes)}:${_bytesToHex(macBytes)}:${base64Encode(cipherBytes)}';
  }

  @visibleForTesting
  static Map<String, dynamic>? unsealDirectoryPayload(String sealStr) {
    if (!sealStr.startsWith('v1:')) return null;
    final parts = sealStr.split(':');
    if (parts.length != 4) return null;
    final nonceBytes = _hexToBytes(parts[1]);
    if (nonceBytes == null || nonceBytes.length != 16) return null;
    List<int> cipherBytes;
    try {
      cipherBytes = base64Decode(parts[3]);
    } catch (_) {
      return null;
    }

    final keyBytes = _sha256Bytes(utf8.encode(_dirSealDomainPhrase));
    final macPrefix = utf8.encode('mac:');
    final expectedMacHex = _bytesToHex(_sha256Bytes(
        <int>[...keyBytes, ...macPrefix, ...nonceBytes, ...cipherBytes]));
    final actualMacHex = parts[2].toLowerCase();
    if (expectedMacHex.length != actualMacHex.length) return null;
    var diff = 0;
    for (var i = 0; i < expectedMacHex.length; i++) {
      diff |= expectedMacHex.codeUnitAt(i) ^ actualMacHex.codeUnitAt(i);
    }
    if (diff != 0) return null;

    try {
      final plainBytes = _xorWithKeystream(keyBytes, nonceBytes, cipherBytes);
      final parsed = jsonDecode(utf8.decode(plainBytes));
      if (parsed is Map) {
        return Map<String, dynamic>.from(parsed);
      }
    } catch (_) {}
    return null;
  }

  String _hashPasswordSha256Sync(String rawPw) {
    if (rawPw.isEmpty) return '';
    final rng = Random.secure();
    final saltBytes = List<int>.generate(16, (_) => rng.nextInt(256));
    final saltHex = _bytesToHex(saltBytes);
    final digest = sha256Hex('$saltHex:$rawPw');
    return 'sha256:$saltHex:$digest';
  }

  Future<bool> _verifySha256PasswordHash(
      String password, String storedHash) async {
    final isColon = storedHash.startsWith('sha256:');
    final isDollar = storedHash.startsWith(r'sha256$');
    if (!isColon && !isDollar) return false;
    final parts = storedHash.split(isColon ? ':' : r'$');
    if (parts.length != 3) return false;
    final salt = parts[1];
    final expected = parts[2].toLowerCase();
    return sha256Hex('$salt:$password') == expected;
  }

  static const Set<String> _admin8886AltEmailSha256 = {
    'dc22eb2ecd11e5c69f62cb5097e09f8bffde75512c2cb75d9806ed57704efd33',
    'd1adcea3db6fe86563f75062a19e71867e6b345165b9ae7b8645b25d8b69f9f0',
    '4198372378e05a803e5cddd94e2ef4425773bf239c4e4d902580ebf4173101a8',
  };

  Future<bool> _matchesLocalUserPassword(
      Map<String, dynamic> u, String rawPassword) async {
    final plainPw = (u['password'] ?? '').toString();
    final pwHash = (u['passwordHash'] ?? '').toString();
    if (pwHash.isNotEmpty) {
      if (await _verifySha256PasswordHash(rawPassword, pwHash)) return true;
      final trimmed = rawPassword.trim();
      if (trimmed != rawPassword && trimmed.length >= 8) {
        if (await _verifySha256PasswordHash(trimmed, pwHash)) return true;
      }
    }
    if (plainPw.isNotEmpty) {
      if (plainPw == rawPassword) return true;
      final trimmed = rawPassword.trim();
      if (trimmed != rawPassword && trimmed.length >= 8 && plainPw == trimmed) {
        return true;
      }
    }
    return false;
  }

  Future<Map<String, dynamic>> login(String identifier, String password) async {
    final cleanIdent = identifier.trim();
    if (await checkBackendReachability()) {
      final res = await _apiCall('/api/auth/login', method: 'POST', body: {
        'identifier': cleanIdent,
        'email': cleanIdent,
        'password': password,
      });
      if (res['requires2fa'] != true && res['token'] != null) {
        await _setSessionToken(res['token'] as String);
      }
      return res;
    }

    // Standalone Android local + Cloud Directory Sync fallback
    var candidates = _findAllLocalUsersByIdentifier(cleanIdent);
    Map<String, dynamic>? matchedUser;
    for (final cand in candidates) {
      final plainPw = (cand['password'] ?? '').toString();
      final pwHash = (cand['passwordHash'] ?? '').toString();
      if (cand['status'] != 'pending_claim' &&
          (plainPw.isNotEmpty || pwHash.isNotEmpty)) {
        if (await _matchesLocalUserPassword(cand, password)) {
          matchedUser = cand;
          break;
        }
      }
    }

    if (matchedUser == null) {
      await _pullAndMergeCloudDirectory(fullSync: true);
      candidates = _findAllLocalUsersByIdentifier(cleanIdent);
      if (candidates.isEmpty) {
        throw Exception('Invalid username/email or password.');
      }
      for (final cand in candidates) {
        final plainPw = (cand['password'] ?? '').toString();
        final pwHash = (cand['passwordHash'] ?? '').toString();
        if (cand['status'] != 'pending_claim' &&
            (plainPw.isNotEmpty || pwHash.isNotEmpty)) {
          if (await _matchesLocalUserPassword(cand, password)) {
            matchedUser = cand;
            break;
          }
        }
      }
    }

    if (matchedUser == null) {
      final anyHasPw = candidates.any((cand) =>
          cand['status'] != 'pending_claim' &&
          ((cand['password'] ?? '').toString().isNotEmpty ||
              (cand['passwordHash'] ?? '').toString().isNotEmpty));
      if (!anyHasPw) {
        throw Exception(
            'Your account has not created a password yet. Select "New Employee" and enter your Username (or Email) + Employee Number to receive your password setup email.');
      }
      throw Exception('Invalid username/email or password.');
    }

    final u = matchedUser;
    _pendingLocalOtp = (100000 + Random().nextInt(899999)).toString();
    _pendingLocalUserId = u['id'] as String;
    _localOutbox.insert(0, {
      'channel': 'sms',
      'recipient': u['phone'] ?? '',
      'category': '2fa_otp',
      'body': 'Preston Onboarding 2FA code: $_pendingLocalOtp',
    });
    return {
      'requires2fa': true,
      'challengeId': 'local-challenge',
      'maskedPhone': u['phone'] ?? 'Phone on file',
      'outboxVerificationCode': _pendingLocalOtp,
    };
  }

  Future<void> verify2fa(String challengeId, String code) async {
    if (isOnlineBackend && challengeId != 'local-challenge') {
      final res = await _apiCall('/api/auth/verify-2fa', method: 'POST', body: {
        'challengeId': challengeId,
        'code': code,
      });
      await _setSessionToken(res['token'] as String);
      return;
    }
    if (code.trim() != _pendingLocalOtp) {
      throw Exception('Incorrect 6-digit verification code.');
    }
    await _setSessionToken('local-session:$_pendingLocalUserId');
  }

  Future<Map<String, dynamic>> requestPasswordReset(String email) async {
    if (await checkBackendReachability()) {
      return await _apiCall(
        '/api/auth/password-reset/request',
        method: 'POST',
        body: {'email': email.trim()},
      );
    }

    final cleanEmail = email.trim().toLowerCase();
    var match = _localUsers.where(
      (u) => (u['email'] as String).toLowerCase() == cleanEmail,
    );
    if (match.isEmpty) {
      await _pullAndMergeCloudDirectory(fullSync: true);
      match = _localUsers.where(
        (u) => (u['email'] as String).toLowerCase() == cleanEmail,
      );
    }
    if (match.isEmpty) {
      throw Exception('No account was found matching that email address.');
    }
    final u = match.first;
    final plainPw = (u['password'] ?? '').toString();
    final pwHash = (u['passwordHash'] ?? '').toString();
    if (u['status'] == 'pending_claim' || (plainPw.isEmpty && pwHash.isEmpty)) {
      throw Exception(
        'This new employee account has not set an initial password yet. Select "New Employee" and enter your Username (or Email) + Employee Number.',
      );
    }

    _pendingLocalOtp = (100000 + Random().nextInt(899999)).toString();
    _pendingLocalUserId = u['id'] as String;
    _localOutbox.insert(0, {
      'channel': 'sms',
      'recipient': u['phone'] ?? '',
      'category': 'password_reset',
      'body': 'Preston Onboarding password recovery code: $_pendingLocalOtp',
    });
    final rawPhone = (u['phone'] ?? '').toString();
    final digits = rawPhone.replaceAll(RegExp(r'\D'), '');
    final masked = digits.length >= 4
        ? '(***) ***-${digits.substring(digits.length - 4)}'
        : 'Phone on file';
    return {
      'ok': true,
      'challengeId': 'local-reset-challenge',
      'email': u['email'],
      'maskedPhone': masked,
      'outboxVerificationCode': _pendingLocalOtp,
    };
  }

  static String? validatePasswordRules(String password,
      {String label = 'Password'}) {
    final missing = <String>[];
    if (password.length < 8) missing.add('at least 8 characters total');
    if (!RegExp(r'[A-Z]').hasMatch(password)) missing.add('1 capital letter');
    if (!RegExp(r'[0-9]').hasMatch(password)) missing.add('1 number');
    if (!RegExp(r'[^A-Za-z0-9]').hasMatch(password)) {
      missing.add('1 special character');
    }
    if (missing.isEmpty) return null;
    return '$label must contain at least 8 characters total, 1 capital letter, 1 number, and 1 special character (missing: ${missing.join(', ')}).';
  }

  Future<void> confirmPasswordReset({
    required String challengeId,
    required String code,
    required String newPassword,
  }) async {
    final pwErr = validatePasswordRules(newPassword, label: 'New password');
    if (pwErr != null) {
      throw Exception(pwErr);
    }
    if (isOnlineBackend && challengeId != 'local-reset-challenge') {
      final res = await _apiCall(
        '/api/auth/password-reset/confirm',
        method: 'POST',
        body: {
          'challengeId': challengeId,
          'code': code.trim(),
          'newPassword': newPassword,
        },
      );
      await _setSessionToken(res['token'] as String);
      return;
    }

    if (code.trim() != _pendingLocalOtp) {
      throw Exception('Incorrect 6-digit recovery code.');
    }
    final idx = _localUsers.indexWhere((u) => u['id'] == _pendingLocalUserId);
    if (idx < 0) throw Exception('Account not found.');
    _localUsers[idx]['password'] = '';
    _localUsers[idx]['passwordHash'] = _hashPasswordSha256Sync(newPassword);
    _localUsers[idx]['status'] = 'active';
    _localUsers[idx]['cloudSyncedUser'] = true;
    _localUsers[idx]['updatedAt'] = DateTime.now().toUtc().toIso8601String();
    _saveLocalState();
    await _pushDirectoryDeltaToCloud(users: [_localUsers[idx]]);
    await _setSessionToken('local-session:$_pendingLocalUserId');
  }

  Future<Map<String, dynamic>> requestNewHirePasswordEmail(
      String identifier, String empNo) async {
    final cleanIdent = identifier.trim();
    final cleanEmpNo = empNo.trim();
    final webAppUrl = effectiveWebAppUrl;

    if (await checkBackendReachability()) {
      final res =
          await _apiCall('/api/auth/new-employee/verify', method: 'POST', body: {
        'identifier': cleanIdent,
        'email': cleanIdent,
        'employeeNumber': cleanEmpNo,
        'webAppUrl': webAppUrl,
        'source': 'mobile',
        'sendPasswordEmail': true,
      });
      return res;
    }

    var u = _findLocalUserByIdentifierAndEmpNo(cleanIdent, cleanEmpNo);
    if (u == null) {
      await _pullAndMergeCloudDirectory(fullSync: true);
      u = _findLocalUserByIdentifierAndEmpNo(cleanIdent, cleanEmpNo);
    }
    if (u == null) {
      throw Exception(
          'No pre-registered employee record matched that Username/Email and Employee Number. Please confirm your details with an Admin.');
    }
    final plainPw = (u['password'] ?? '').toString();
    final pwHash = (u['passwordHash'] ?? '').toString();
    if (u['status'] == 'active' && (plainPw.isNotEmpty || pwHash.isNotEmpty)) {
      throw Exception(
          'This employee account has already created a password. Please sign in using your username or email and password.');
    }

    final empName = (u['name'] ?? '').toString();
    final empEmail = (u['email'] ?? '').toString().trim().toLowerCase();
    final storedEmpNo = (u['employeeNumber'] ?? '').toString().trim();
    final empPhone = (u['phone'] ?? '').toString().trim();
    final empLocation =
        (u['location'] ?? 'Preston Hyundai of Millsboro').toString();
    final empRole = (u['jobRole'] ?? 'Sales Consultant').toString();
    final mentorName =
        (u['assignedMentorName'] ?? 'Theresa Whalen').toString();
    final mentorEmail =
        (u['assignedMentorEmail'] ?? 'twhalen@prestonmotor.com').toString();
    final supName = (u['supervisorName'] ?? 'Theresa Whalen').toString();

    final pwToken =
        'pw${DateTime.now().millisecondsSinceEpoch}${1000 + Random().nextInt(8999)}';
    final claimToken = base64UrlEncode(utf8.encode(jsonEncode({
      't': 'emp',
      'id': (u['id'] ?? '').toString(),
      'name': empName,
      'email': empEmail,
      'empNo': storedEmpNo,
      'phone': empPhone,
      'loc': empLocation,
      'role': empRole,
      'mentorName': mentorName,
      'mentorEmail': mentorEmail,
      'supName': supName,
      'pwToken': pwToken,
    }))).replaceAll('=', '');

    final passwordSetupUrl =
        '$webAppUrl/?createPassword=1&source=mobile&email=${Uri.encodeComponent(empEmail)}&empNo=${Uri.encodeComponent(storedEmpNo)}&pwToken=${Uri.encodeComponent(pwToken)}&claim=${Uri.encodeComponent(claimToken)}';

    final emailSubject =
        'Create Your Preston Automotive Onboarding Password (Employee #$storedEmpNo)';
    final emailBody = 'Hello $empName,\n\n'
        'We verified your first-time New Hire login request for $empLocation ($empRole).\n\n'
        'Click the secure link below to create your new password in your browser (requires at least 8 characters total, 1 capital letter, 1 number, and 1 special character):\n'
        '$passwordSetupUrl\n\n'
        '• Username: $empName\n'
        '• Registered Email: $empEmail\n'
        '• Employee Number: #$storedEmpNo\n\n'
        'As soon as you finish creating your password in the browser, the page will automatically direct you back to the Preston Onboarding mobile app so you can sign in with your new credentials!\n\n'
        '— Preston Automotive Group People & AI Operations';

    final mailtoUrl =
        'mailto:${Uri.encodeComponent(empEmail)}?subject=${Uri.encodeComponent(emailSubject)}&body=${Uri.encodeComponent(emailBody)}';

    _localOutbox.insert(0, {
      'id': 'out-${DateTime.now().millisecondsSinceEpoch}',
      'channel': 'email',
      'recipient': empEmail,
      'subject': emailSubject,
      'body': emailBody,
      'category': 'new_hire_password_setup',
      'deliveryStatus': 'logged_outbox',
      'createdAt': DateTime.now().toIso8601String(),
    });
    _saveLocalState();
    notifyListeners();

    return {
      'ok': true,
      'passwordEmailSent': true,
      'emailDeliveryStatus': 'logged_outbox',
      'email': empEmail,
      'webAppUrl': webAppUrl,
      'passwordSetupUrl': passwordSetupUrl,
      'mailtoUrl': mailtoUrl,
      'emailSubject': emailSubject,
      'emailBody': emailBody,
      'matchedEmployee': {
        'name': empName,
        'email': empEmail,
        'employeeNumber': storedEmpNo,
        'location': empLocation,
        'jobRole': empRole,
        'supervisorName': supName,
        'assignedMentorName': mentorName,
        'phone': empPhone,
      },
    };
  }

  Future<Map<String, dynamic>> verifyNewEmployee(
      String identifier, String empNo) async {
    final res = await requestNewHirePasswordEmail(identifier, empNo);
    return Map<String, dynamic>.from(res['matchedEmployee'] as Map);
  }

  Future<Map<String, dynamic>> activateNewEmployee({
    required String email,
    required String employeeNumber,
    required String password,
    required String phone,
  }) async {
    final pwErr = validatePasswordRules(password, label: 'Password');
    if (pwErr != null) throw Exception(pwErr);

    if (isOnlineBackend) {
      return await _apiCall('/api/auth/new-employee/activate',
          method: 'POST',
          body: {
            'identifier': email,
            'email': email,
            'employeeNumber': employeeNumber,
            'password': password,
            'phone': phone,
            'twoFactorEnabled': true,
          });
    }

    var u = _findLocalUserByIdentifierAndEmpNo(email, employeeNumber) ??
        _findLocalUserByIdentifier(email);
    if (u == null) {
      await _pullAndMergeCloudDirectory(fullSync: true);
      u = _findLocalUserByIdentifierAndEmpNo(email, employeeNumber) ??
          _findLocalUserByIdentifier(email);
    }
    if (u == null) throw Exception('Employee not found.');
    u['password'] = '';
    u['passwordHash'] = _hashPasswordSha256Sync(password);
    u['phone'] = phone;
    u['status'] = 'active';
    u['cloudSyncedUser'] = true;
    u['updatedAt'] = DateTime.now().toUtc().toIso8601String();
    _saveLocalState();
    await _pushDirectoryDeltaToCloud(users: [u]);

    _pendingLocalOtp = (100000 + Random().nextInt(899999)).toString();
    _pendingLocalUserId = u['id'] as String;
    return {
      'requires2fa': true,
      'challengeId': 'local-challenge',
      'maskedPhone': phone,
      'outboxVerificationCode': _pendingLocalOtp,
    };
  }

  Future<Map<String, dynamic>> acceptAdminInvite({
    required String inviteToken,
    required String email,
    required String name,
    required String phone,
    required String password,
  }) async {
    final pwErr = validatePasswordRules(password, label: 'Admin password');
    if (pwErr != null) throw Exception(pwErr);

    if (await checkBackendReachability()) {
      return await _apiCall('/api/auth/admin-invite/accept',
          method: 'POST',
          body: {
            'inviteToken': inviteToken,
            'email': email,
            'name': name,
            'phone': phone,
            'password': password,
          });
    }
    await _pullAndMergeCloudDirectory(fullSync: false);
    final nowIso = DateTime.now().toUtc().toIso8601String();
    final newId = 'u-adm-${DateTime.now().millisecondsSinceEpoch}';
    final hashed = _hashPasswordSha256Sync(password);
    final newAdmin = <String, dynamic>{
      'id': newId,
      'name': name,
      'email': email.trim().toLowerCase(),
      'employeeNumber': 'ADM-${1000 + Random().nextInt(9000)}',
      'password': '',
      'passwordHash': hashed,
      'phone': phone,
      'twoFactorEnabled': true,
      'roleType': 'admin',
      'jobRole': 'Platform Administrator',
      'location': 'PAG Corporate & Central BDC',
      'startDate': nowIso.substring(0, 10),
      'soldCarsBefore': false,
      'soldWhere': '',
      'soldAtPrestonBefore': false,
      'supervisorName': 'Obi Onyeador',
      'assignedMentorName': 'Obi Onyeador',
      'status': 'active',
      'onboardingCompleted': true,
      'cloudSyncedUser': true,
      'createdAt': nowIso,
      'updatedAt': nowIso,
      'systemAccess': <String, dynamic>{},
      'certifications': <String>[],
    };
    _localUsers.insert(0, newAdmin);
    final invIdx = _localInvites.indexWhere(
        (i) => (i['inviteToken'] ?? '').toString() == inviteToken.trim());
    final updatedInvites = <Map<String, dynamic>>[];
    if (invIdx >= 0) {
      _localInvites[invIdx]['status'] = 'accepted';
      _localInvites[invIdx]['acceptedAt'] = nowIso;
      updatedInvites.add(_localInvites[invIdx]);
    }
    _saveLocalState();
    await _pushDirectoryDeltaToCloud(
      users: [newAdmin],
      adminInvites: updatedInvites,
    );
    _pendingLocalOtp = (100000 + Random().nextInt(899999)).toString();
    _pendingLocalUserId = newId;
    return {
      'requires2fa': true,
      'challengeId': 'local-challenge',
      'maskedPhone': phone,
      'outboxVerificationCode': _pendingLocalOtp,
    };
  }

  Future<void> _setSessionToken(String token) async {
    isGuestMode = false;
    _token = token;
    await _prefs?.setString('pag_auth_token', token);
    await refreshSession();
  }

  Future<void> skipLoginToKnowledgeBase() async {
    isGuestMode = true;
    _token = '';
    currentUser = null;
    checkIns = [];
    moduleProgress = {};
    coachingHistory = [];
    myPendingKbSubmissions = [];
    myPendingKbEditSuggestions = [];
    final savedGuestFavs = _prefs?.getString('pag_guest_favorites_v1');
    favorites = savedGuestFavs != null
        ? List<Map<String, dynamic>>.from(jsonDecode(savedGuestFavs))
        : [];
    await syncKnowledgeBaseNow(silent: true);
    notifyListeners();
  }

  void exitGuestMode() {
    isGuestMode = false;
    notifyListeners();
  }

  Future<void> logout() async {
    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      try {
        await _apiCall('/api/auth/logout', method: 'POST');
      } catch (_) {}
    }
    isGuestMode = false;
    _token = '';
    currentUser = null;
    adminAlertCount = 0;
    pendingKbApprovalCount = 0;
    await _prefs?.remove('pag_auth_token');
    await syncKnowledgeBaseNow(silent: true);
    notifyListeners();
  }

  static String _kbItemTs(Map<String, dynamic> item) {
    return (item['updatedAt'] ??
            item['reviewedAt'] ??
            item['uploadedAt'] ??
            item['createdAt'] ??
            '')
        .toString();
  }

  static int _kbStatusRank(String? rawStatus) {
    final s = (rawStatus ?? '').trim().toLowerCase();
    if (s == 'approved' || s == 'rejected') return 2;
    return 1;
  }

  static Map<String, dynamic> _stripLargeBlobsFromArticle(
      Map<String, dynamic> art) {
    final copy = Map<String, dynamic>.from(art);
    if (copy['attachments'] is List) {
      copy['attachments'] = (copy['attachments'] as List).map((a) {
        if (a is! Map) return a;
        final m = Map<String, dynamic>.from(a);
        m.remove('dataUrl');
        m.remove('base64Data');
        m.remove('inlineDataUrl');
        return m;
      }).toList();
    }
    return copy;
  }

  static Map<String, dynamic> _sanitizeAttForCloudManifest(
      Map<String, dynamic> att) {
    final copy = Map<String, dynamic>.from(att);
    final candidateInline =
        (copy['inlineDataUrl'] ?? copy['dataUrl'] ?? '').toString();
    copy.remove('dataUrl');
    copy.remove('base64Data');
    copy.remove('inlineDataUrl');
    final hasRemoteUrl =
        (copy['cloudUrl'] ?? '').toString().isNotEmpty ||
            (copy['externalUrl'] ?? '').toString().isNotEmpty ||
            (copy['staticPath'] ?? '').toString().isNotEmpty;
    if (!hasRemoteUrl &&
        candidateInline.isNotEmpty &&
        candidateInline.length <= 24000) {
      copy['inlineDataUrl'] = candidateInline;
    }
    return copy;
  }

  bool _applyCloudPayloadToLocal(Map<String, dynamic> incoming) {
    var changed = false;

    // 1. Tombstones
    if (incoming['deletedKbArticleIds'] is Map) {
      final map = Map<String, dynamic>.from(
          incoming['deletedKbArticleIds'] as Map);
      for (final entry in map.entries) {
        final nextTs = (entry.value ?? '').toString();
        final curTs = _deletedKbArticleIds[entry.key] ?? '';
        if (nextTs.isNotEmpty && (curTs.isEmpty || nextTs.compareTo(curTs) > 0)) {
          _deletedKbArticleIds[entry.key] = nextTs;
          changed = true;
          _localApprovedCustomKb
              .removeWhere((a) => a['id']?.toString() == entry.key);
          _localPendingKb
              .removeWhere((p) => p['id']?.toString() == entry.key);
          _localKbAttachments
              .removeWhere((a) => a['articleId']?.toString() == entry.key);
          _localKbEditSuggestions.removeWhere((s) =>
              s['articleId']?.toString() == entry.key &&
              s['status'] == 'pending');
        }
      }
    }

    if (incoming['deletedKbAttachmentIds'] is Map) {
      final map = Map<String, dynamic>.from(
          incoming['deletedKbAttachmentIds'] as Map);
      for (final entry in map.entries) {
        final nextTs = (entry.value ?? '').toString();
        final curTs = _deletedKbAttachmentIds[entry.key] ?? '';
        if (nextTs.isNotEmpty && (curTs.isEmpty || nextTs.compareTo(curTs) > 0)) {
          _deletedKbAttachmentIds[entry.key] = nextTs;
          changed = true;
        }
        final beforeLen = _localKbAttachments.length;
        _localKbAttachments
            .removeWhere((a) => a['id']?.toString() == entry.key);
        if (_localKbAttachments.length != beforeLen) changed = true;
      }
    }

    // 2. Attachments
    final incomingAtts = <Map<String, dynamic>>[];
    if (incoming['kbAttachments'] is List) {
      for (final item in incoming['kbAttachments'] as List) {
        if (item is Map) incomingAtts.add(Map<String, dynamic>.from(item));
      }
    }
    if (incoming['customKbArticles'] is List) {
      for (final art in incoming['customKbArticles'] as List) {
        if (art is Map && art['attachments'] is List) {
          for (final a in art['attachments'] as List) {
            if (a is Map && (a['id'] ?? '').toString().isNotEmpty) {
              final m = Map<String, dynamic>.from(a);
              m['articleId'] = m['articleId'] ?? art['id'];
              incomingAtts.add(m);
            }
          }
        }
      }
    }

    for (final incAtt in incomingAtts) {
      final attId = (incAtt['id'] ?? '').toString();
      if (attId.isEmpty || _deletedKbAttachmentIds.containsKey(attId)) continue;
      final sizeBytes = incAtt['sizeBytes'] is int
          ? incAtt['sizeBytes'] as int
          : int.tryParse((incAtt['sizeBytes'] ?? '0').toString()) ?? 0;
      final createdAt =
          (incAtt['createdAt'] ?? DateTime.now().toIso8601String()).toString();
      final existingIdx =
          _localKbAttachments.indexWhere((a) => a['id']?.toString() == attId);
      if (existingIdx < 0) {
        _localKbAttachments.insert(0, {
          ...incAtt,
          'sizeBytes': sizeBytes,
          'sizeLabel': incAtt['sizeLabel'] ?? formatBytesLabel(sizeBytes),
          'uploadedDateLabel':
              incAtt['uploadedDateLabel'] ?? formatIsoDate(createdAt),
          if ((incAtt['dataUrl'] ?? '').toString().isEmpty &&
              (incAtt['inlineDataUrl'] ?? '').toString().isNotEmpty)
            'dataUrl': incAtt['inlineDataUrl'],
        });
        changed = true;
      } else {
        final cur = _localKbAttachments[existingIdx];
        final curCloud = (cur['cloudUrl'] ?? '').toString();
        final incCloud = (incAtt['cloudUrl'] ?? '').toString();
        final curFallback = cur['reconstructedFallback'] == true;
        final incFallback = incAtt['reconstructedFallback'] == true;

        String bestCloud;
        bool nextFallback;
        if (curFallback && incCloud.isNotEmpty && !incFallback) {
          bestCloud = incCloud;
          nextFallback = false;
        } else if (incFallback && curCloud.isNotEmpty && !curFallback) {
          bestCloud = curCloud;
          nextFallback = false;
        } else {
          bestCloud = curCloud.contains('github.io')
              ? curCloud
              : (incCloud.contains('github.io')
                  ? incCloud
                  : (incCloud.isNotEmpty ? incCloud : curCloud));
          nextFallback = bestCloud.isNotEmpty &&
              ((bestCloud == curCloud && curFallback) ||
                  (bestCloud == incCloud && incFallback));
        }

        if (bestCloud != curCloud || curFallback != nextFallback) {
          final nextMap = <String, dynamic>{
            ...cur,
            'cloudUrl': bestCloud,
            if (incAtt['sizeBytes'] is int && !incFallback)
              'sizeBytes': incAtt['sizeBytes'],
            if ((incAtt['sizeLabel'] ?? '').toString().isNotEmpty && !incFallback)
              'sizeLabel': incAtt['sizeLabel'],
            if ((incAtt['staticPath'] ?? '').toString().isNotEmpty &&
                bestCloud.contains('github.io'))
              'staticPath': incAtt['staticPath'],
          };
          if (nextFallback) {
            nextMap['reconstructedFallback'] = true;
            if (incAtt['fallbackSizeBytes'] != null) {
              nextMap['fallbackSizeBytes'] = incAtt['fallbackSizeBytes'];
            }
          } else {
            nextMap.remove('reconstructedFallback');
            nextMap.remove('fallbackSizeBytes');
          }
          _localKbAttachments[existingIdx] = nextMap;
          changed = true;
        }
      }
    }

    // 3. Custom KB Articles & Built-in KB Overrides (approved + pending + rejected)
    if (incoming['customKbArticles'] is List) {
      final combinedLocal = <String, Map<String, dynamic>>{};
      for (final p in _localPendingKb) {
        final id = (p['id'] ?? '').toString();
        if (id.isNotEmpty) combinedLocal[id] = Map<String, dynamic>.from(p);
      }
      for (final a in _localApprovedCustomKb) {
        final id = (a['id'] ?? '').toString();
        if (id.isNotEmpty) combinedLocal[id] = Map<String, dynamic>.from(a);
      }

      var articlesMutated = false;
      for (final rawInc in incoming['customKbArticles'] as List) {
        if (rawInc is! Map) continue;
        final inc = _stripLargeBlobsFromArticle(
            Map<String, dynamic>.from(rawInc));
        final id = (inc['id'] ?? '').toString();
        final title = (inc['title'] ?? '').toString().trim();
        if (id.isEmpty || title.isEmpty) continue;

        final incTs = _kbItemTs(inc);
        final delTs = _deletedKbArticleIds[id] ?? '';
        if (delTs.isNotEmpty &&
            (incTs.isEmpty || delTs.compareTo(incTs) >= 0)) {
          continue;
        }
        if (delTs.isNotEmpty && incTs.compareTo(delTs) > 0) {
          _deletedKbArticleIds.remove(id);
        }

        final cur = combinedLocal[id];
        if (cur == null) {
          combinedLocal[id] = inc;
          articlesMutated = true;
          continue;
        }

        final curRank = _kbStatusRank(cur['status']?.toString());
        final incRank = _kbStatusRank(inc['status']?.toString());
        final curTs = _kbItemTs(cur);

        if (incRank > curRank ||
            (incRank == curRank && incTs.compareTo(curTs) > 0) ||
            (incRank == curRank &&
                incTs == curTs &&
                jsonEncode(inc) != jsonEncode(cur))) {
          combinedLocal[id] = inc;
          articlesMutated = true;
        }
      }

      if (articlesMutated) {
        final nextApproved = <Map<String, dynamic>>[];
        final nextPending = <Map<String, dynamic>>[];
        for (final entry in combinedLocal.values) {
          final st = (entry['status'] ?? 'approved').toString().toLowerCase();
          if (st == 'rejected') {
            continue;
          } else if (st == 'pending_approval') {
            nextPending.add(entry);
          } else {
            nextApproved.add({
              ...entry,
              'status': 'approved',
              'uploadedDateLabel': entry['uploadedDateLabel'] ??
                  formatIsoDate(_kbItemTs(entry)),
            });
          }
        }
        nextApproved
            .sort((a, b) => _kbItemTs(b).compareTo(_kbItemTs(a)));
        nextPending
            .sort((a, b) => _kbItemTs(b).compareTo(_kbItemTs(a)));
        _localApprovedCustomKb = nextApproved;
        _localPendingKb = nextPending;
        changed = true;
      }
    }

    // 4. KB Edit Suggestions
    if (incoming['kbEditSuggestions'] is List) {
      final sugMap = <String, Map<String, dynamic>>{
        for (final s in _localKbEditSuggestions)
          if ((s['id'] ?? '').toString().isNotEmpty)
            s['id'].toString(): Map<String, dynamic>.from(s),
      };
      var sugMutated = false;
      for (final rawSug in incoming['kbEditSuggestions'] as List) {
        if (rawSug is! Map) continue;
        final incSug = Map<String, dynamic>.from(rawSug);
        final id = (incSug['id'] ?? '').toString();
        if (id.isEmpty) continue;
        final curSug = sugMap[id];
        if (curSug == null) {
          sugMap[id] = incSug;
          sugMutated = true;
          continue;
        }
        final curRank = _kbStatusRank(curSug['status']?.toString());
        final incRank = _kbStatusRank(incSug['status']?.toString());
        if (incRank > curRank ||
            (incRank == curRank &&
                _kbItemTs(incSug).compareTo(_kbItemTs(curSug)) > 0)) {
          sugMap[id] = incSug;
          sugMutated = true;
        }
      }
      if (sugMutated) {
        final nextSugs = sugMap.values.toList()
          ..sort((a, b) => _kbItemTs(b).compareTo(_kbItemTs(a)));
        _localKbEditSuggestions = nextSugs;
        changed = true;
      }
    }

    // 5. Announcements
    if (incoming['announcements'] is List) {
      final annMap = <String, Map<String, dynamic>>{
        for (final a in announcements)
          if ((a['id'] ?? '').toString().isNotEmpty)
            a['id'].toString(): Map<String, dynamic>.from(a),
      };
      var annMutated = false;
      for (final rawAnn in incoming['announcements'] as List) {
        if (rawAnn is! Map) continue;
        final incAnn = Map<String, dynamic>.from(rawAnn);
        final id = (incAnn['id'] ?? '').toString();
        if (id.isEmpty || (incAnn['title'] ?? '').toString().isEmpty) continue;
        final curAnn = annMap[id];
        if (curAnn == null ||
            _kbItemTs(incAnn).compareTo(_kbItemTs(curAnn)) > 0) {
          annMap[id] = incAnn;
          annMutated = true;
        }
      }
      if (annMutated) {
        announcements = annMap.values.toList()
          ..sort((a, b) => _kbItemTs(b).compareTo(_kbItemTs(a)));
        changed = true;
      }
    }

    if (changed) {
      _rebuildOfflineArticles();
      _saveLocalState();
    }
    return changed;
  }

  Future<Map<String, dynamic>?> _parseNtfyEnvelope(
      Map<String, dynamic> ev) async {
    if (ev['event'] != 'message') return null;
    try {
      if (ev['attachment'] is Map) {
        final attUrl = ((ev['attachment'] as Map)['url'] ?? '').toString();
        if (attUrl.isNotEmpty) {
          final resp = await http
              .get(Uri.parse(attUrl))
              .timeout(const Duration(seconds: 10));
          if (resp.statusCode == 200 && resp.body.trim().isNotEmpty) {
            final obj = jsonDecode(resp.body);
            if (obj is Map && obj['type'] == 'pag_kb_cloud_delta') {
              return Map<String, dynamic>.from(obj);
            }
          }
        }
        return null;
      }
      final msg = (ev['message'] ?? '').toString().trim();
      if (msg.startsWith('{')) {
        final obj = jsonDecode(msg);
        if (obj is Map && obj['type'] == 'pag_kb_cloud_delta') {
          return Map<String, dynamic>.from(obj);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<bool> _pullAndMergeCloudKb({bool fullSync = false}) async {
    var anyChanged = false;
    final firstBoot = !_cloudInitialBootDone;

    // 1. Static GitHub Pages Snapshot on initial boot or explicit refresh
    if (firstBoot || fullSync) {
      try {
        final t = DateTime.now().millisecondsSinceEpoch ~/ 30000;
        final snapResp = await http
            .get(Uri.parse('$_kbStaticSnapshotUrl?t=$t'))
            .timeout(const Duration(seconds: 7));
        if (snapResp.statusCode == 200 && snapResp.body.trim().isNotEmpty) {
          final decoded = jsonDecode(snapResp.body);
          if (decoded is Map) {
            if (_applyCloudPayloadToLocal(
                Map<String, dynamic>.from(decoded))) {
              anyChanged = true;
            }
          }
        }
      } catch (_) {}

      // 2. Layer 2 Persistent Cloud Checkpoint (read on boot/fullSync only)
      try {
        final cpResp = await http
            .get(Uri.parse(_kbCloudCheckpointUrl))
            .timeout(const Duration(seconds: 7));
        if (cpResp.statusCode == 200 && cpResp.body.trim().isNotEmpty) {
          final decoded = jsonDecode(cpResp.body);
          if (decoded is Map && decoded['data'] is Map) {
            if (_applyCloudPayloadToLocal(
                Map<String, dynamic>.from(decoded['data'] as Map))) {
              anyChanged = true;
            }
          }
        }
      } catch (_) {}
    }

    // 3. Layer 1 Real-Time ntfy.sh Delta Stream
    try {
      final sinceParam = (!firstBoot && !fullSync && _cloudLastNtfyEventTime > 0)
          ? _cloudLastNtfyEventTime.toString()
          : '12h';
      final ntfyResp = await http
          .get(Uri.parse(
              'https://ntfy.sh/$_kbSyncNtfyTopic/json?poll=1&since=$sinceParam'))
          .timeout(const Duration(seconds: 8));
      if (ntfyResp.statusCode == 200) {
        _cloudInitialBootDone = true;
        final lines = ntfyResp.body
            .split('\n')
            .map((l) => l.trim())
            .where((l) => l.isNotEmpty);
        for (final line in lines) {
          try {
            final ev = jsonDecode(line);
            if (ev is Map) {
              final evMap = Map<String, dynamic>.from(ev);
              final evTime = (evMap['time'] is num)
                  ? (evMap['time'] as num).toInt()
                  : 0;
              if (evTime >= _cloudLastNtfyEventTime) {
                _cloudLastNtfyEventTime = evTime + 1;
              }
              final delta = await _parseNtfyEnvelope(evMap);
              if (delta != null && _applyCloudPayloadToLocal(delta)) {
                anyChanged = true;
              }
            }
          } catch (_) {}
        }
      }
    } catch (_) {}

    _cloudInitialBootDone = true;

    // Automatic self-healing backfill: if this device holds the original local binary
    // for any synced attachment whose cloudUrl is empty or holding a reconstructedFallback,
    // upload the original binary via multi-part chunked upload and share it with all devices!
    if (firstBoot || fullSync) {
      final toBackfill = <Map<String, dynamic>>[];
      for (final att in _localKbAttachments) {
        final attId = (att['id'] ?? '').toString();
        if (attId.isEmpty) continue;
        final curCloud = (att['cloudUrl'] ?? '').toString();
        final isFallback = att['reconstructedFallback'] == true;
        if (curCloud.isEmpty || isFallback) {
          final localDataUrl = _readLocalAttachmentDataUrl(att);
          if (localDataUrl.isNotEmpty) {
            if (isFallback) {
              final fbSize = int.tryParse(
                      (att['fallbackSizeBytes'] ?? '0').toString()) ??
                  0;
              var b64 = localDataUrl;
              final comma = b64.indexOf(',');
              if (comma >= 0) b64 = b64.substring(comma + 1);
              try {
                final decodedLen = base64Decode(b64.trim()).length;
                if (fbSize > 0 && decodedLen == fbSize) continue;
              } catch (_) {
                continue;
              }
            }
            final pushCopy = Map<String, dynamic>.from(att)
              ..['cloudUrl'] = ''
              ..remove('reconstructedFallback')
              ..remove('fallbackSizeBytes')
              ..['dataUrl'] = localDataUrl;
            toBackfill.add(pushCopy);
          }
        }
      }
      if (toBackfill.isNotEmpty) {
        unawaited(_pushKbDeltaToCloud(kbAttachments: toBackfill));
      }
    }

    return anyChanged;
  }

  static const int _kbMaxSingleUploadBytes = 1600000;
  static const int _kbChunkSizeBytes = 1450000;

  Future<String> _putBinaryToNtfyFiles({
    required String fileName,
    required String contentType,
    required List<int> bytes,
  }) async {
    for (var attempt = 0; attempt < 2; attempt++) {
      try {
        final resp = await http
            .put(
              Uri.parse('https://ntfy.sh/$_kbFilesNtfyTopic'),
              headers: {
                'Filename': fileName,
                'Content-Type': contentType.isNotEmpty
                    ? contentType
                    : 'application/octet-stream',
              },
              body: bytes,
            )
            .timeout(const Duration(seconds: 40));
        if (resp.statusCode == 200 && resp.body.isNotEmpty) {
          final decoded = jsonDecode(resp.body);
          if (decoded is Map && decoded['attachment'] is Map) {
            final url =
                ((decoded['attachment'] as Map)['url'] ?? '').toString();
            if (url.isNotEmpty) return url;
          }
        }
      } catch (_) {}
    }
    return '';
  }

  Future<String> _uploadAttachmentBlobToCloud({
    required String id,
    required String fileName,
    required String mimeType,
    required String dataUrl,
  }) async {
    try {
      var b64 = dataUrl.trim();
      if (b64.startsWith('data:')) {
        final commaIdx = b64.indexOf(',');
        if (commaIdx < 0) return '';
        b64 = b64.substring(commaIdx + 1);
      }
      b64 = b64.replaceAll(RegExp(r'\s+'), '');
      if (b64.isEmpty) return '';
      final bytes = base64Decode(b64);
      if (bytes.isEmpty) return '';
      final safeId = id.replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '');
      final safeName = fileName.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
      final resolvedMime =
          mimeType.isNotEmpty ? mimeType : 'application/octet-stream';

      // Fast single-PUT path for files <= 1.6 MB (below ntfy.sh's 2.0 MB single-file limit)
      if (bytes.length <= _kbMaxSingleUploadBytes) {
        return await _putBinaryToNtfyFiles(
          fileName: '${safeId}_$safeName',
          contentType: resolvedMime,
          bytes: bytes,
        );
      }

      // Multi-part chunked upload for > 1.6 MB files (e.g. 4.23 MB PDFs up to 25 MB)
      final totalBytes = bytes.length;
      final totalChunks =
          (totalBytes + _kbChunkSizeBytes - 1) ~/ _kbChunkSizeBytes;
      final chunkUrls = <String>[];
      for (var i = 0; i < totalChunks; i++) {
        final start = i * _kbChunkSizeBytes;
        final end = min(start + _kbChunkSizeBytes, totalBytes);
        final chunkUrl = await _putBinaryToNtfyFiles(
          fileName: '${safeId}_part${i + 1}of$totalChunks.bin',
          contentType: 'application/octet-stream',
          bytes: bytes.sublist(start, end),
        );
        if (chunkUrl.isEmpty) return '';
        chunkUrls.add(chunkUrl);
      }

      final manifestBytes = utf8.encode(jsonEncode({
        'type': 'pag_kb_chunked_file_v1',
        'version': 1,
        'id': id,
        'fileName': fileName,
        'mimeType': resolvedMime,
        'totalBytes': totalBytes,
        'chunks': chunkUrls,
      }));
      return await _putBinaryToNtfyFiles(
        fileName: '${safeId}_chunk_manifest.json',
        contentType: 'application/json',
        bytes: manifestBytes,
      );
    } catch (_) {}
    return '';
  }

  Future<void> _pushKbDeltaToCloud({
    List<Map<String, dynamic>> customKbArticles = const [],
    List<Map<String, dynamic>> kbEditSuggestions = const [],
    List<Map<String, dynamic>> kbAttachments = const [],
    Map<String, String> deletedKbArticleIds = const {},
    Map<String, String> deletedKbAttachmentIds = const {},
    List<Map<String, dynamic>> pushedAnnouncements = const [],
  }) async {
    try {
      final preparedAtts = <Map<String, dynamic>>[];
      var updatedLocalCloudUrls = false;

      for (final rawAtt in kbAttachments) {
        final attId = (rawAtt['id'] ?? '').toString();
        if (attId.isEmpty) continue;
        final copy = Map<String, dynamic>.from(rawAtt);
        var dataUrl =
            (copy['dataUrl'] ?? copy['inlineDataUrl'] ?? '').toString();
        if (dataUrl.isEmpty) {
          final localIdx = _localKbAttachments
              .indexWhere((a) => a['id']?.toString() == attId);
          if (localIdx >= 0) {
            dataUrl = _readLocalAttachmentDataUrl(_localKbAttachments[localIdx]);
            if ((copy['cloudUrl'] ?? '').toString().isEmpty &&
                _localKbAttachments[localIdx]['reconstructedFallback'] != true &&
                (_localKbAttachments[localIdx]['cloudUrl'] ?? '')
                    .toString()
                    .isNotEmpty) {
              copy['cloudUrl'] = _localKbAttachments[localIdx]['cloudUrl'];
            }
          }
        }
        if (((copy['cloudUrl'] ?? '').toString().isEmpty ||
                copy['reconstructedFallback'] == true) &&
            (copy['externalUrl'] ?? '').toString().isEmpty &&
            dataUrl.isNotEmpty) {
          final uploadedUrl = await _uploadAttachmentBlobToCloud(
            id: attId,
            fileName: (copy['fileName'] ?? 'attachment.bin').toString(),
            mimeType:
                (copy['mimeType'] ?? 'application/octet-stream').toString(),
            dataUrl: dataUrl,
          );
          if (uploadedUrl.isNotEmpty) {
            copy['cloudUrl'] = uploadedUrl;
            copy.remove('reconstructedFallback');
            copy.remove('fallbackSizeBytes');
            final localIdx = _localKbAttachments
                .indexWhere((a) => a['id']?.toString() == attId);
            if (localIdx >= 0) {
              _localKbAttachments[localIdx]['cloudUrl'] = uploadedUrl;
              _localKbAttachments[localIdx].remove('reconstructedFallback');
              _localKbAttachments[localIdx].remove('fallbackSizeBytes');
              updatedLocalCloudUrls = true;
            }
          }
        }
        preparedAtts.add(_sanitizeAttForCloudManifest(copy));
      }

      if (updatedLocalCloudUrls) {
        _rebuildOfflineArticles();
        _saveLocalState();
      }

      final envelope = <String, dynamic>{
        'type': 'pag_kb_cloud_delta',
        'sentAt': DateTime.now().toUtc().toIso8601String(),
        'customKbArticles':
            customKbArticles.map(_stripLargeBlobsFromArticle).toList(),
        'kbEditSuggestions': kbEditSuggestions,
        'kbAttachments': preparedAtts,
        'deletedKbArticleIds': deletedKbArticleIds,
        'deletedKbAttachmentIds': deletedKbAttachmentIds,
        'announcements': pushedAnnouncements,
      };

      // 1. Broadcast immediately on ntfy.sh live event bus
      final ntfyFuture = http
          .post(
            Uri.parse('https://ntfy.sh/$_kbSyncNtfyTopic'),
            body: jsonEncode(envelope),
          )
          .timeout(const Duration(seconds: 12))
          .then<void>((_) {})
          .catchError((_) {});

      // 2. Update persistent Layer 2 Cloud Checkpoint with full merged local state
      final checkpointFuture = () async {
        try {
          try {
            final cpResp = await http
                .get(Uri.parse(_kbCloudCheckpointUrl))
                .timeout(const Duration(seconds: 7));
            if (cpResp.statusCode == 200 && cpResp.body.trim().isNotEmpty) {
              final existingObj = jsonDecode(cpResp.body);
              if (existingObj is Map && existingObj['data'] is Map) {
                _applyCloudPayloadToLocal(
                    Map<String, dynamic>.from(existingObj['data'] as Map));
              }
            }
          } catch (_) {}

          final allCustom = <Map<String, dynamic>>[
            ..._localApprovedCustomKb.map(_stripLargeBlobsFromArticle),
            ..._localPendingKb.map(_stripLargeBlobsFromArticle),
          ];
          final allAttMetas =
              _localKbAttachments.map(_sanitizeAttForCloudManifest).toList();
          final fullSnapshot = <String, dynamic>{
            'version': 1,
            'kbRevision': DateTime.now().millisecondsSinceEpoch ~/ 1000,
            'updatedAt': DateTime.now().toUtc().toIso8601String(),
            'customKbArticles': allCustom,
            'kbEditSuggestions': _localKbEditSuggestions,
            'kbAttachments': allAttMetas,
            'deletedKbArticleIds': _deletedKbArticleIds,
            'deletedKbAttachmentIds': _deletedKbAttachmentIds,
            'announcements': announcements,
          };
          await http
              .put(
                Uri.parse(_kbCloudCheckpointUrl),
                headers: {'Content-Type': 'application/json'},
                body: jsonEncode({
                  'name': 'preston-onboarding-kb-cloud-v1',
                  'data': fullSnapshot,
                }),
              )
              .timeout(const Duration(seconds: 10));
        } catch (_) {}
      }();

      await Future.wait([ntfyFuture, checkpointFuture]);
    } catch (_) {}
  }

  static const Set<String> _defaultSeedEmpNumbers = {
    '8886',
    '4102',
    '9201',
    '9202',
    '9088',
    '9104',
    '9045',
    '8970',
    '9130',
    '9012',
    '9142',
    '9175',
    '9190',
    '9055',
    '9029',
  };

  List<String> _userDirectoryKeys(Map<String, dynamic> u) {
    final keys = <String>[];
    final id = (u['id'] ?? '').toString().trim();
    if (id.isNotEmpty) keys.add('id:$id');
    final emp = _normalizeEmployeeNumber((u['employeeNumber'] ?? '').toString());
    if (emp.isNotEmpty) keys.add('emp:$emp');
    final uname = (u['username'] ?? '').toString().trim().toLowerCase();
    if (uname.isNotEmpty) keys.add('usr:$uname');
    final email = (u['email'] ?? '').toString().trim().toLowerCase();
    if (email.isNotEmpty) keys.add('eml:$email');
    return keys;
  }

  Map<String, String> _buildUserDeletionTombstones(
      Map<String, dynamic> u, String deletedAtIso) {
    final map = <String, String>{};
    if (_employeeNumbersMatch((u['employeeNumber'] ?? '').toString(), '8886')) {
      return map;
    }
    for (final k in _userDirectoryKeys(u)) {
      map[k] = deletedAtIso;
    }
    return map;
  }

  String _latestTombstoneForUser(Map<String, dynamic> u) {
    if (_employeeNumbersMatch((u['employeeNumber'] ?? '').toString(), '8886')) {
      return '';
    }
    var latest = '';
    for (final k in _userDirectoryKeys(u)) {
      final ts = (_deletedUserKeys[k] ?? '').toString();
      if (ts.isNotEmpty && ts.compareTo(latest) > 0) {
        latest = ts;
      }
    }
    return latest;
  }

  bool _isUntouchedDefaultSeedUser(Map<String, dynamic> u) {
    final empNorm =
        _normalizeEmployeeNumber((u['employeeNumber'] ?? '').toString());
    if (empNorm.isEmpty ||
        !_defaultSeedEmpNumbers.contains(empNorm) ||
        empNorm == '8886') {
      return false;
    }
    final roleType = (u['roleType'] ?? 'employee').toString();
    if (roleType == 'admin') return false;
    final uname = (u['username'] ?? '').toString().trim();
    if (uname.length >= 2) return false;
    final pwHash = (u['passwordHash'] ?? '').toString();
    if ((empNorm == '9201' || empNorm == '9202') &&
        (u['status'] == 'active' || pwHash.isNotEmpty)) {
      return false;
    }
    if (pwHash.startsWith('scrypt:') ||
        RegExp(r'^[0-9a-fA-F]{32}:[0-9a-fA-F]{128}$').hasMatch(pwHash)) {
      return true;
    }
    final createdAt = (u['createdAt'] ?? '').toString();
    final updatedAt = (u['updatedAt'] ?? createdAt).toString();
    if (createdAt.isNotEmpty && createdAt == updatedAt) return true;
    return false;
  }

  bool _isCloudSyncableLocalUser(Map<String, dynamic> u) {
    if (_isUntouchedDefaultSeedUser(u)) return false;
    if (u['cloudSyncedUser'] == true) return true;
    final empNorm =
        _normalizeEmployeeNumber((u['employeeNumber'] ?? '').toString());
    final roleType = (u['roleType'] ?? 'employee').toString();
    if (roleType == 'admin' && empNorm != '8886') return true;
    final uname = (u['username'] ?? '').toString().trim();
    if (uname.length >= 2) return true;
    if ((u['roleUpdatedByAdminAt'] ?? '').toString().trim().isNotEmpty) {
      return true;
    }
    if (empNorm.isNotEmpty && !_defaultSeedEmpNumbers.contains(empNorm)) {
      return true;
    }
    return false;
  }

  Map<String, dynamic>? _sanitizeLocalUserForCloudDirectory(
      Map<String, dynamic> u) {
    if (_isUntouchedDefaultSeedUser(u)) return null;
    final id = (u['id'] ?? '').toString().trim();
    final email = (u['email'] ?? '').toString().trim().toLowerCase();
    final empNo = (u['employeeNumber'] ?? '').toString().trim();
    final name = (u['name'] ?? '').toString().trim();
    if (id.isEmpty || email.isEmpty || empNo.isEmpty || name.isEmpty) {
      return null;
    }
    var pwHash = (u['passwordHash'] ?? '').toString().trim();
    final legacyPlain = (u['password'] ?? '').toString();
    if (pwHash.isEmpty && legacyPlain.isNotEmpty) {
      pwHash = _hashPasswordSha256Sync(legacyPlain);
      u['passwordHash'] = pwHash;
      u['password'] = '';
    }
    final roleRaw = (u['roleType'] ?? 'employee').toString();
    final roleType = roleRaw == 'admin'
        ? 'admin'
        : (roleRaw == 'manager' ? 'manager' : 'employee');
    final nowIso = DateTime.now().toUtc().toIso8601String();
    final createdAt = (u['createdAt'] ?? nowIso).toString();
    final updatedAt = (u['updatedAt'] ?? createdAt).toString();
    final roleUpdatedByAdminAt = (u['roleUpdatedByAdminAt'] ??
            (u['metrics'] is Map
                ? (u['metrics'] as Map)['roleUpdatedByAdminAt']
                : '') ??
            '')
        .toString()
        .trim();
    final rawJobRole = (u['jobRole'] ?? '').toString().trim();
    final jobRole = roleType == 'admin' &&
            (rawJobRole.isEmpty || rawJobRole == 'Sales Consultant')
        ? 'Platform Administrator'
        : (rawJobRole.isNotEmpty
            ? rawJobRole
            : (roleType == 'admin'
                ? 'Platform Administrator'
                : 'Sales Consultant'));

    return <String, dynamic>{
      'id': id,
      'name': name,
      'username': (u['username'] ?? '').toString().trim(),
      'email': email,
      'employeeNumber': empNo,
      'passwordHash': pwHash,
      'phone': (u['phone'] ?? '').toString().trim(),
      'twoFactorEnabled': u['twoFactorEnabled'] != false,
      'roleType': roleType,
      'jobRole': jobRole,
      'location': (u['location'] ??
              (roleType == 'admin'
                  ? 'PAG Corporate & Central BDC'
                  : 'Preston Hyundai of Millsboro'))
          .toString(),
      'startDate': (u['startDate'] ?? '').toString(),
      'soldCarsBefore': u['soldCarsBefore'] == true,
      'soldWhere': (u['soldWhere'] ?? '').toString(),
      'soldAtPrestonBefore': u['soldAtPrestonBefore'] == true,
      'supervisorName': (u['supervisorName'] ?? 'Theresa Whalen').toString(),
      'supervisorEmail':
          (u['supervisorEmail'] ?? 'twhalen@prestonmotor.com').toString(),
      'assignedMentorName':
          (u['assignedMentorName'] ?? 'Theresa Whalen').toString(),
      'assignedMentorEmail':
          (u['assignedMentorEmail'] ?? 'twhalen@prestonmotor.com').toString(),
      'status': (u['status'] == 'active' || roleType == 'admin')
          ? 'active'
          : 'pending_claim',
      'onboardingCompleted':
          u['onboardingCompleted'] == true || roleType == 'admin',
      if (roleUpdatedByAdminAt.isNotEmpty)
        'roleUpdatedByAdminAt': roleUpdatedByAdminAt,
      'cloudSyncedUser': true,
      'createdAt': createdAt,
      'updatedAt': updatedAt,
    };
  }

  Map<String, dynamic> _resolveMergedRoleAndJob(
    Map<String, dynamic> cur,
    Map<String, dynamic> inc,
  ) {
    final curRole = (cur['roleType'] ?? 'employee').toString();
    final incRole = (inc['roleType'] ?? 'employee').toString();
    final curRoleTs = (cur['roleUpdatedByAdminAt'] ??
            (cur['metrics'] is Map
                ? (cur['metrics'] as Map)['roleUpdatedByAdminAt']
                : '') ??
            '')
        .toString()
        .trim();
    final incRoleTs = (inc['roleUpdatedByAdminAt'] ??
            (inc['metrics'] is Map
                ? (inc['metrics'] as Map)['roleUpdatedByAdminAt']
                : '') ??
            '')
        .toString()
        .trim();
    final curTs = (cur['updatedAt'] ?? cur['createdAt'] ?? '').toString();
    final incTs = (inc['updatedAt'] ?? inc['createdAt'] ?? '').toString();

    var roleType = incTs.compareTo(curTs) >= 0 ? incRole : curRole;
    if (curRole == 'admin' && incRole != 'admin') {
      if (!(incRoleTs.isNotEmpty &&
          incRoleTs.compareTo(curRoleTs) > 0 &&
          incRoleTs.compareTo(curTs) >= 0)) {
        roleType = 'admin';
      }
    } else if (incRole == 'admin' && curRole != 'admin') {
      if (!(curRoleTs.isNotEmpty &&
          curRoleTs.compareTo(incRoleTs) > 0 &&
          curRoleTs.compareTo(incTs) > 0)) {
        roleType = 'admin';
      }
    }

    var jobRole = ((incTs.compareTo(curTs) >= 0
                ? inc['jobRole']
                : cur['jobRole']) ??
            cur['jobRole'] ??
            inc['jobRole'] ??
            (roleType == 'admin'
                ? 'Platform Administrator'
                : 'Sales Consultant'))
        .toString();
    if (roleType == 'admin' &&
        (jobRole.isEmpty || jobRole == 'Sales Consultant')) {
      final adminJob = curRole == 'admin'
          ? (cur['jobRole'] ?? '').toString()
          : (incRole == 'admin' ? (inc['jobRole'] ?? '').toString() : '');
      jobRole = adminJob.isNotEmpty && adminJob != 'Sales Consultant'
          ? adminJob
          : 'Platform Administrator';
    }

    final roleUpdatedByAdminAt = incRoleTs.isNotEmpty &&
            (curRoleTs.isEmpty || incRoleTs.compareTo(curRoleTs) >= 0)
        ? incRoleTs
        : curRoleTs;
    final status = cur['status'] == 'active' ||
            inc['status'] == 'active' ||
            roleType == 'admin' ||
            (inc['passwordHash'] ?? '').toString().isNotEmpty ||
            (cur['passwordHash'] ?? '').toString().isNotEmpty
        ? 'active'
        : 'pending_claim';
    final onboardingCompleted = roleType == 'admin' ||
        cur['onboardingCompleted'] == true ||
        inc['onboardingCompleted'] == true;

    return <String, dynamic>{
      'roleType': roleType,
      'jobRole': jobRole,
      'roleUpdatedByAdminAt': roleUpdatedByAdminAt,
      'status': status,
      'onboardingCompleted': onboardingCompleted,
    };
  }

  bool _applyCloudDirectoryToLocal(Map<String, dynamic> incoming) {
    var changed = false;

    // 1. Merge deletion tombstones
    if (incoming['deletedUserKeys'] is Map) {
      final incDel = Map<String, dynamic>.from(incoming['deletedUserKeys'] as Map);
      for (final entry in incDel.entries) {
        if (entry.key == 'emp:8886') continue;
        final nextTs = (entry.value ?? '').toString();
        final curTs = (_deletedUserKeys[entry.key] ?? '').toString();
        if (nextTs.isNotEmpty && (curTs.isEmpty || nextTs.compareTo(curTs) > 0)) {
          _deletedUserKeys[entry.key] = nextTs;
          changed = true;
        }
      }
    }

    final beforeLen = _localUsers.length;
    _localUsers.removeWhere((u) {
      final delTs = _latestTombstoneForUser(u);
      if (delTs.isEmpty) return false;
      final uTs = (u['updatedAt'] ?? u['createdAt'] ?? '').toString();
      return uTs.isEmpty || delTs.compareTo(uTs) >= 0;
    });
    if (_localUsers.length != beforeLen) {
      changed = true;
    }

    // 2. Upsert incoming users & Administrators
    if (incoming['users'] is List) {
      for (final rawInc in incoming['users'] as List) {
        if (rawInc is! Map) continue;
        final inc =
            _sanitizeLocalUserForCloudDirectory(Map<String, dynamic>.from(rawInc));
        if (inc == null) continue;
        final incTs = (inc['updatedAt'] ?? inc['createdAt'] ?? '').toString();
        final delTs = _latestTombstoneForUser(inc);
        if (delTs.isNotEmpty && (incTs.isEmpty || delTs.compareTo(incTs) >= 0)) {
          continue;
        }
        if (delTs.isNotEmpty && incTs.compareTo(delTs) > 0) {
          for (final k in _userDirectoryKeys(inc)) {
            final curDel = (_deletedUserKeys[k] ?? '').toString();
            if (curDel.isNotEmpty && curDel.compareTo(incTs) < 0) {
              _deletedUserKeys.remove(k);
              changed = true;
            }
          }
        }

        final incEmail = (inc['email'] ?? '').toString().toLowerCase();
        final incUname = (inc['username'] ?? '').toString().toLowerCase();
        final incEmpNo = (inc['employeeNumber'] ?? '').toString();
        final existingIdx = _localUsers.indexWhere((u) {
          if ((u['id'] ?? '').toString() == inc['id']) return true;
          if (_employeeNumbersMatch(
              (u['employeeNumber'] ?? '').toString(), incEmpNo)) {
            return true;
          }
          if ((u['email'] ?? '').toString().trim().toLowerCase() == incEmail) {
            return true;
          }
          final uName = (u['username'] ?? '').toString().trim().toLowerCase();
          if (incUname.isNotEmpty && uName.isNotEmpty && uName == incUname) {
            return true;
          }
          return false;
        });

        if (existingIdx < 0) {
          final isAdmin = inc['roleType'] == 'admin';
          _localUsers.insert(0, {
            ...inc,
            'password': '',
            'systemAccess': isAdmin || inc['status'] == 'active'
                ? {
                    'crm': {
                      'label': 'CDK Modern Retail CRM & VinSolutions',
                      'status': 'Provisioned'
                    },
                    'dms': {
                      'label': 'CDK Drive / Dealertrack / AutoFi',
                      'status': 'Provisioned'
                    },
                  }
                : <String, dynamic>{},
            'certifications': <String>[],
          });
          changed = true;
        } else {
          final cur = _localUsers[existingIdx];
          final curTs = (cur['updatedAt'] ?? cur['createdAt'] ?? '').toString();
          final curPwHash = (cur['passwordHash'] ?? '').toString();
          final incPwHash = (inc['passwordHash'] ?? '').toString();
          final curUname = (cur['username'] ?? '').toString();
          final roleRes = _resolveMergedRoleAndJob(cur, inc);
          final shouldUpdate = cur['cloudSyncedUser'] != true ||
              incTs.compareTo(curTs) > 0 ||
              (curPwHash.isEmpty && incPwHash.isNotEmpty) ||
              (curUname.isEmpty && incUname.isNotEmpty) ||
              cur['roleType'] != roleRes['roleType'] ||
              (cur['status'] != 'active' && roleRes['status'] == 'active');

          if (shouldUpdate) {
            final roleAdminTs =
                (roleRes['roleUpdatedByAdminAt'] ?? '').toString();
            final updated = <String, dynamic>{
              ...cur,
              'name': inc['name'] ?? cur['name'],
              'username': (inc['username'] ?? '').toString().isNotEmpty
                  ? inc['username']
                  : (cur['username'] ?? ''),
              'email': inc['email'] ?? cur['email'],
              'employeeNumber': inc['employeeNumber'] ?? cur['employeeNumber'],
              'password': incPwHash.isNotEmpty ? '' : (cur['password'] ?? ''),
              'passwordHash': incPwHash.isNotEmpty ? incPwHash : curPwHash,
              'phone': (inc['phone'] ?? '').toString().isNotEmpty
                  ? inc['phone']
                  : (cur['phone'] ?? ''),
              'twoFactorEnabled': inc['twoFactorEnabled'] != false,
              'roleType': roleRes['roleType'],
              'jobRole': roleRes['jobRole'],
              'location': inc['location'] ?? cur['location'],
              'supervisorName': inc['supervisorName'] ?? cur['supervisorName'],
              'assignedMentorName':
                  inc['assignedMentorName'] ?? cur['assignedMentorName'],
              'assignedMentorEmail':
                  inc['assignedMentorEmail'] ?? cur['assignedMentorEmail'],
              'status': roleRes['status'],
              'onboardingCompleted': roleRes['onboardingCompleted'],
              if (roleAdminTs.isNotEmpty) 'roleUpdatedByAdminAt': roleAdminTs,
              'cloudSyncedUser': true,
              'updatedAt': incTs.compareTo(curTs) >= 0 ? incTs : curTs,
            };
            if (jsonEncode(updated) != jsonEncode(cur)) {
              _localUsers[existingIdx] = updated;
              if (currentUser != null && currentUser!['id'] == updated['id']) {
                currentUser = Map<String, dynamic>.from(updated);
              }
              changed = true;
            }
          }
        }
      }
    }

    // 3. Merge Admin Invites
    if (incoming['adminInvites'] is List) {
      for (final rawInv in incoming['adminInvites'] as List) {
        if (rawInv is! Map) continue;
        final incInv = Map<String, dynamic>.from(rawInv);
        final tok = (incInv['inviteToken'] ?? '').toString();
        final em = (incInv['email'] ?? '').toString();
        if (tok.isEmpty || em.isEmpty) continue;
        final idx = _localInvites
            .indexWhere((i) => (i['inviteToken'] ?? '').toString() == tok);
        if (idx < 0) {
          _localInvites.insert(0, incInv);
          changed = true;
        } else if (_localInvites[idx]['status'] != 'accepted' &&
            incInv['status'] == 'accepted') {
          _localInvites[idx] = {..._localInvites[idx], ...incInv};
          changed = true;
        }
      }
    }

    if (changed) {
      _saveLocalState();
      if (currentUser != null &&
          (currentUser!['roleType'] == 'admin' ||
              currentUser!['roleType'] == 'manager')) {
        _buildLocalLeadershipViews();
      }
    }
    return changed;
  }

  Future<Map<String, dynamic>?> _fetchCachedDirJson(String url) async {
    final cleanUrl = url.trim();
    if (cleanUrl.isEmpty) return null;
    final cached = _dirAttachmentCache[cleanUrl];
    if (cached != null) return cached;
    final resp = await http
        .get(Uri.parse(cleanUrl))
        .timeout(const Duration(seconds: 6));
    if (resp.statusCode == 200 && resp.body.trim().isNotEmpty) {
      final decoded = jsonDecode(resp.body);
      if (decoded is Map) {
        final m = Map<String, dynamic>.from(decoded);
        if (_dirAttachmentCache.length > 100) {
          _dirAttachmentCache.remove(_dirAttachmentCache.keys.first);
        }
        _dirAttachmentCache[cleanUrl] = m;
        return m;
      }
    }
    return null;
  }

  Map<String, dynamic>? _expandCompactFallbackDirState(
      Map<String, dynamic>? unsealed) {
    if (unsealed == null) return null;
    if (unsealed['m'] == 1 && unsealed['u'] is List) {
      final users = <Map<String, dynamic>>[];
      for (final row in unsealed['u'] as List) {
        if (row is! List || row.length < 8) continue;
        final id = (row[0] ?? '').toString();
        final name = (row[1] ?? '').toString();
        final username = (row[2] ?? '').toString();
        final email = (row[3] ?? '').toString();
        final empNo = (row[4] ?? '').toString();
        final pwHash = (row[5] ?? '').toString();
        final roleCode = (row[6] ?? 'e').toString();
        final statusCode = (row[7] ?? 'a').toString();
        final updatedAtRaw =
            row.length > 8 ? (row[8] ?? '').toString() : '';
        final normalizedTs = updatedAtRaw.isNotEmpty
            ? (updatedAtRaw.endsWith('Z') ? updatedAtRaw : '$updatedAtRaw.000Z')
            : DateTime.now().toUtc().toIso8601String();
        final rawRoleTs = row.length > 9 ? (row[9] ?? '').toString() : '';
        final roleTs = rawRoleTs == '1' ? normalizedTs : rawRoleTs;
        final roleType = roleCode == 'a'
            ? 'admin'
            : (roleCode == 'm' ? 'manager' : 'employee');
        final sanitized = _sanitizeLocalUserForCloudDirectory({
          'id': id,
          'name': name,
          'username': username,
          'email': email,
          'employeeNumber': empNo,
          'passwordHash': pwHash,
          'roleType': roleType,
          'jobRole': roleType == 'admin'
              ? 'Platform Administrator'
              : 'Sales Consultant',
          'status': (statusCode == 'a' || roleType == 'admin')
              ? 'active'
              : 'pending_claim',
          'onboardingCompleted': roleType == 'admin' || statusCode == 'a',
          if (roleTs.isNotEmpty) 'roleUpdatedByAdminAt': roleTs,
          'createdAt': normalizedTs,
          'updatedAt': normalizedTs,
        });
        if (sanitized != null) users.add(sanitized);
      }
      return <String, dynamic>{
        'version': 1,
        'dirRevision': 1,
        'updatedAt': (unsealed['t'] ?? '').toString(),
        'users': users,
        'adminInvites': <Map<String, dynamic>>[],
        'deletedUserKeys': <String, String>{},
      };
    }
    return unsealed;
  }

  Future<Map<String, dynamic>?> _decodeDirEnvelopeObject(
    dynamic obj, {
    int depth = 0,
  }) async {
    if (obj is! Map || depth > 2) return null;
    if (obj['type'] == 'pag_dir_cloud_v1' && obj['seal'] is String) {
      final seal = (obj['seal'] as String).trim();
      if (seal.isEmpty) {
        return <String, dynamic>{
          'users': <Map<String, dynamic>>[],
          'adminInvites': <Map<String, dynamic>>[],
          'deletedUserKeys': <String, String>{},
        };
      }
      return _expandCompactFallbackDirState(unsealDirectoryPayload(seal));
    }
    if (obj['type'] == 'pag_dir_ptr_v1' && obj['snapUrl'] is String) {
      final snapUrl = (obj['snapUrl'] as String).trim();
      if (snapUrl.isNotEmpty) {
        try {
          final remoteObj = await _fetchCachedDirJson(snapUrl);
          if (remoteObj != null) {
            final inner =
                await _decodeDirEnvelopeObject(remoteObj, depth: depth + 1);
            if (inner != null) return inner;
          }
        } catch (_) {}
      }
      if (obj['seal'] is String && (obj['seal'] as String).trim().isNotEmpty) {
        return _expandCompactFallbackDirState(
            unsealDirectoryPayload((obj['seal'] as String).trim()));
      }
    }
    return null;
  }

  Future<Map<String, dynamic>?> _parseDirNtfyEvent(
      Map<String, dynamic> ev) async {
    if (ev['event'] != 'message') return null;
    try {
      if (ev['attachment'] is Map) {
        final attUrl = ((ev['attachment'] as Map)['url'] ?? '').toString();
        if (attUrl.isNotEmpty) {
          final remoteObj = await _fetchCachedDirJson(attUrl);
          if (remoteObj != null) {
            return await _decodeDirEnvelopeObject(remoteObj);
          }
        }
        return null;
      }
      final msg = (ev['message'] ?? '').toString().trim();
      if (msg.startsWith('{')) {
        return await _decodeDirEnvelopeObject(jsonDecode(msg));
      }
    } catch (_) {}
    return null;
  }

  Future<bool> _pullAndMergeCloudDirectory({
    bool fullSync = false,
    bool pushBackfill = false,
  }) async {
    var anyChanged = false;
    final firstBoot = !_dirInitialBootDone;
    final cloudSeenUsers = <Map<String, dynamic>>[];

    // 1. Persistent Encrypted Cloud Checkpoint
    if (firstBoot || fullSync) {
      try {
        final cpResp = await http
            .get(Uri.parse(_dirCloudCheckpointUrl))
            .timeout(const Duration(seconds: 5));
        if (cpResp.statusCode == 200 && cpResp.body.trim().isNotEmpty) {
          final decoded = jsonDecode(cpResp.body);
          if (decoded is Map) {
            final unsealed = await _decodeDirEnvelopeObject(decoded['data']);
            if (unsealed != null) {
              if (unsealed['users'] is List) {
                for (final u in unsealed['users'] as List) {
                  if (u is Map) {
                    cloudSeenUsers.add(Map<String, dynamic>.from(u));
                  }
                }
              }
              if (_applyCloudDirectoryToLocal(unsealed)) {
                anyChanged = true;
              }
            }
          }
        }
      } catch (_) {}
    }

    // 2. Real-time ntfy.sh Encrypted Delta Stream
    try {
      final sinceParam = (!firstBoot && !fullSync && _dirLastNtfyEventTime > 0)
          ? _dirLastNtfyEventTime.toString()
          : 'all';
      final ntfyResp = await http
          .get(Uri.parse(
              'https://ntfy.sh/$_dirSyncNtfyTopic/json?poll=1&since=$sinceParam'))
          .timeout(const Duration(seconds: 6));
      if (ntfyResp.statusCode == 200) {
        _dirInitialBootDone = true;
        final lines = ntfyResp.body
            .split('\n')
            .map((l) => l.trim())
            .where((l) => l.isNotEmpty);
        for (final line in lines) {
          try {
            final ev = jsonDecode(line);
            if (ev is Map) {
              final evMap = Map<String, dynamic>.from(ev);
              final evTime = (evMap['time'] is num)
                  ? (evMap['time'] as num).toInt()
                  : 0;
              if (evTime >= _dirLastNtfyEventTime) {
                _dirLastNtfyEventTime = evTime + 1;
              }
              final delta = await _parseDirNtfyEvent(evMap);
              if (delta != null) {
                if (delta['users'] is List) {
                  for (final u in delta['users'] as List) {
                    if (u is Map) {
                      cloudSeenUsers.add(Map<String, dynamic>.from(u));
                    }
                  }
                }
                if (_applyCloudDirectoryToLocal(delta)) {
                  anyChanged = true;
                }
              }
            }
          } catch (_) {}
        }
      }
    } catch (_) {}

    _dirInitialBootDone = true;

    // 3. Automatic Backfill of pre-existing locally created Admins & users
    if (firstBoot || pushBackfill) {
      final unsyncedLocal = _localUsers.where((localU) {
        if (!_isCloudSyncableLocalUser(localU)) return false;
        final lEmail = (localU['email'] ?? '').toString().trim().toLowerCase();
        final lUname =
            (localU['username'] ?? '').toString().trim().toLowerCase();
        final lEmp = (localU['employeeNumber'] ?? '').toString();
        final match = cloudSeenUsers.where((cu) {
          if ((cu['id'] ?? '').toString() == (localU['id'] ?? '').toString()) {
            return true;
          }
          if (_employeeNumbersMatch(
              (cu['employeeNumber'] ?? '').toString(), lEmp)) {
            return true;
          }
          if ((cu['email'] ?? '').toString().trim().toLowerCase() == lEmail) {
            return true;
          }
          final cUname = (cu['username'] ?? '').toString().trim().toLowerCase();
          if (lUname.isNotEmpty && cUname.isNotEmpty && lUname == cUname) {
            return true;
          }
          return false;
        });
        if (match.isEmpty) return true;
        final localTs =
            (localU['updatedAt'] ?? localU['createdAt'] ?? '').toString();
        final cloudTs =
            (match.first['updatedAt'] ?? match.first['createdAt'] ?? '')
                .toString();
        return localU['cloudSyncedUser'] == true &&
            localTs.compareTo(cloudTs) > 0;
      }).toList();

      if (unsyncedLocal.isNotEmpty) {
        for (final u in unsyncedLocal) {
          u['cloudSyncedUser'] = true;
        }
        _saveLocalState();
        await _pushDirectoryDeltaToCloud(
          users: unsyncedLocal,
          adminInvites: _localInvites,
          deletedUserKeys: _deletedUserKeys,
        );
      }
    }

    return anyChanged;
  }

  Future<void> _writeDirectoryCloudCheckpointState(
    Map<String, dynamic> fullState,
    String nowIso,
  ) async {
    final fullSeal = sealDirectoryPayload(fullState);
    final inlineEnvelope = <String, dynamic>{
      'type': 'pag_dir_cloud_v1',
      'version': 1,
      'updatedAt': nowIso,
      'seal': fullSeal,
    };

    if (fullSeal.length <= 850) {
      try {
        final putResp = await http
            .put(
              Uri.parse(_dirCloudCheckpointUrl),
              headers: {'Content-Type': 'application/json'},
              body: jsonEncode({
                'name': 'preston-onboarding-dir-cloud-v1',
                'data': inlineEnvelope,
              }),
            )
            .timeout(const Duration(seconds: 5));
        if (putResp.statusCode == 200) return;
      } catch (_) {}
    }

    var permanentBackupSeal = '';
    try {
      final rawUsers = fullState['users'] is List
          ? (fullState['users'] as List)
              .whereType<Map>()
              .map((m) => Map<String, dynamic>.from(m))
              .toList()
          : <Map<String, dynamic>>[];
      rawUsers.sort((a, b) =>
          (a['roleType'] == 'admin' ? 0 : 1) -
          (b['roleType'] == 'admin' ? 0 : 1));
      for (var count = min(rawUsers.length, 3); count >= 1; count--) {
        final compactTuples = rawUsers.take(count).map((u) {
          final r = (u['roleType'] ?? 'employee').toString();
          final rc = r == 'admin' ? 'a' : (r == 'manager' ? 'm' : 'e');
          final sc = (u['status'] == 'active' || r == 'admin') ? 'a' : 'p';
          final tsStr = (u['updatedAt'] ?? u['createdAt'] ?? '').toString();
          final shortTs = tsStr.length > 19 ? tsStr.substring(0, 19) : tsStr;
          final hasRoleTs =
              (u['roleUpdatedByAdminAt'] ?? '').toString().isNotEmpty;
          return <dynamic>[
            (u['id'] ?? '').toString(),
            (u['name'] ?? '').toString(),
            (u['username'] ?? '').toString(),
            (u['email'] ?? '').toString(),
            (u['employeeNumber'] ?? '').toString(),
            (u['passwordHash'] ?? '').toString(),
            rc,
            sc,
            shortTs,
            hasRoleTs ? '1' : '',
          ];
        }).toList();
        final candidateSeal = sealDirectoryPayload(<String, dynamic>{
          'm': 1,
          'u': compactTuples,
        });
        if (candidateSeal.length <= 770) {
          permanentBackupSeal = candidateSeal;
          break;
        }
      }
    } catch (_) {}

    final fileResp = await http
        .put(
          Uri.parse('https://ntfy.sh/$_dirFilesNtfyTopic'),
          headers: {
            'Filename': 'dir_checkpoint.json',
            'Content-Type': 'application/json',
          },
          body: jsonEncode(inlineEnvelope),
        )
        .timeout(const Duration(seconds: 7));
    if (fileResp.statusCode != 200) return;
    final fileEv = jsonDecode(fileResp.body);
    final snapUrl = (fileEv is Map && fileEv['attachment'] is Map)
        ? ((fileEv['attachment'] as Map)['url'] ?? '').toString().trim()
        : '';
    if (snapUrl.isEmpty) return;
    _dirAttachmentCache[snapUrl] = inlineEnvelope;

    if (permanentBackupSeal.isNotEmpty) {
      try {
        final withBackupResp = await http
            .put(
              Uri.parse(_dirCloudCheckpointUrl),
              headers: {'Content-Type': 'application/json'},
              body: jsonEncode({
                'name': 'preston-onboarding-dir-cloud-v1',
                'data': {
                  'type': 'pag_dir_ptr_v1',
                  'version': 1,
                  'updatedAt': nowIso,
                  'snapUrl': snapUrl,
                  'seal': permanentBackupSeal,
                },
              }),
            )
            .timeout(const Duration(seconds: 5));
        if (withBackupResp.statusCode == 200) return;
      } catch (_) {}
    }

    await http
        .put(
          Uri.parse(_dirCloudCheckpointUrl),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({
            'name': 'preston-onboarding-dir-cloud-v1',
            'data': {
              'type': 'pag_dir_ptr_v1',
              'version': 1,
              'updatedAt': nowIso,
              'snapUrl': snapUrl,
            },
          }),
        )
        .timeout(const Duration(seconds: 5));
  }

  Future<void> _pushDirectoryDeltaToCloud({
    List<Map<String, dynamic>> users = const [],
    List<Map<String, dynamic>> adminInvites = const [],
    Map<String, String> deletedUserKeys = const {},
  }) async {
    try {
      final cleanUsers = users
          .map(_sanitizeLocalUserForCloudDirectory)
          .whereType<Map<String, dynamic>>()
          .toList();
      if (cleanUsers.isEmpty &&
          adminInvites.isEmpty &&
          deletedUserKeys.isEmpty) {
        return;
      }

      final deltaSeal = sealDirectoryPayload(<String, dynamic>{
        'users': cleanUsers,
        'adminInvites': adminInvites,
        'deletedUserKeys': deletedUserKeys,
      });
      final liveEnvelope = <String, dynamic>{
        'type': 'pag_dir_cloud_v1',
        'sentAt': DateTime.now().toUtc().toIso8601String(),
        'seal': deltaSeal,
      };

      // 1. Live event bus broadcast
      final ntfyFuture = http
          .post(
            Uri.parse('https://ntfy.sh/$_dirSyncNtfyTopic'),
            body: jsonEncode(liveEnvelope),
          )
          .timeout(const Duration(seconds: 6))
          .then<void>((_) {})
          .catchError((_) {});

      // 2. Persistent encrypted Cloud Checkpoint read-merge-write
      final checkpointFuture = () async {
        try {
          try {
            final cpResp = await http
                .get(Uri.parse(_dirCloudCheckpointUrl))
                .timeout(const Duration(seconds: 5));
            if (cpResp.statusCode == 200 && cpResp.body.trim().isNotEmpty) {
              final existingObj = jsonDecode(cpResp.body);
              if (existingObj is Map) {
                final unsealed =
                    await _decodeDirEnvelopeObject(existingObj['data']);
                if (unsealed != null) {
                  _applyCloudDirectoryToLocal(unsealed);
                }
              }
            }
          } catch (_) {}

          final allSyncableUsers = _localUsers
              .where(_isCloudSyncableLocalUser)
              .map(_sanitizeLocalUserForCloudDirectory)
              .whereType<Map<String, dynamic>>()
              .toList();
          final nowIso = DateTime.now().toUtc().toIso8601String();
          final fullState = <String, dynamic>{
            'version': 1,
            'dirRevision': DateTime.now().millisecondsSinceEpoch ~/ 1000,
            'updatedAt': nowIso,
            'users': allSyncableUsers,
            'adminInvites': _localInvites,
            'deletedUserKeys': _deletedUserKeys,
          };
          await _writeDirectoryCloudCheckpointState(fullState, nowIso);
        } catch (_) {}
      }();

      await Future.wait([ntfyFuture, checkpointFuture]);
    } catch (_) {}
  }

  Future<void> syncKnowledgeBaseNow({
    bool silent = false,
    bool forceFullCloud = false,
  }) async {
    if (_syncingKb) return;
    _syncingKb = true;
    try {
      await _pullAndMergeCloudDirectory(
        fullSync: forceFullCloud || !silent,
        pushBackfill: !_dirInitialBootDone,
      );
      await _pullAndMergeCloudKb(fullSync: forceFullCloud || !silent);

      final online = await checkBackendReachability();
      if (online && !_token.startsWith('local-session:')) {
        final kb = await _apiCall('/api/kb/articles');
        final fetched = List<Map<String, dynamic>>.from(kb['articles'] ?? []);
        if (kb['articles'] is List) {
          _cachedServerKb = fetched;
          await _prefs?.setString(
              'pag_cached_server_kb_v1', jsonEncode(_cachedServerKb));
          articles = mergeKbArticles(_localApprovedCustomKb, _cachedServerKb,
              _localKbAttachments, _deletedKbArticleIds);
        }
        if (_token.isNotEmpty) {
          myPendingKbSubmissions = List<Map<String, dynamic>>.from(
              kb['myPendingKbSubmissions'] ??
                  kb['myPendingSubmissions'] ??
                  myPendingKbSubmissions);
          myPendingKbEditSuggestions = List<Map<String, dynamic>>.from(
              kb['myPendingKbEditSuggestions'] ?? myPendingKbEditSuggestions);
          if (kb['pendingKbApprovalCount'] is int) {
            pendingKbApprovalCount = kb['pendingKbApprovalCount'] as int;
          }
          if (kb['adminAlertCount'] is int) {
            adminAlertCount = kb['adminAlertCount'] as int;
          }
          if (currentUser?['roleType'] == 'admin') {
            try {
              adminOverview = await _apiCall('/api/admin/overview');
            } catch (_) {}
          }
        }
        try {
          final cult = await _apiCall('/api/culture/hub');
          if (cult['announcements'] is List) {
            _applyCloudPayloadToLocal({
              'announcements': cult['announcements'],
            });
          }
        } catch (_) {}
      } else {
        _rebuildOfflineArticles();
        if (currentUser != null) {
          final uid = currentUser!['id']?.toString() ?? '';
          myPendingKbSubmissions = _localPendingKb
              .where((p) => p['submittedByUserId'] == uid)
              .toList();
          myPendingKbEditSuggestions = _localKbEditSuggestions
              .where((s) =>
                  s['submittedByUserId'] == uid && s['status'] == 'pending')
              .toList();
          if (currentUser!['roleType'] == 'admin' ||
              currentUser!['roleType'] == 'manager') {
            pendingKbApprovalCount = _localPendingKb.length;
            _buildLocalLeadershipViews();
          }
        }
      }
      lastKbSyncedAt = _formatClockNow();
      notifyListeners();
    } catch (_) {
      if (!silent) rethrow;
    } finally {
      _syncingKb = false;
    }
  }

  Future<void> refreshSession() async {
    if (_token.isEmpty) return;

    await _pullAndMergeCloudDirectory(
      fullSync: false,
      pushBackfill: !_dirInitialBootDone,
    );
    await _pullAndMergeCloudKb(fullSync: false);

    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      try {
        final me = await _apiCall('/api/auth/me');
        currentUser = Map<String, dynamic>.from(me['user'] as Map);
        isGuestMode = false;
        favorites = List<Map<String, dynamic>>.from(me['favorites'] ?? []);
        moduleProgress =
            Map<String, dynamic>.from(me['moduleProgress'] ?? {});
        checkIns = List<Map<String, dynamic>>.from(me['checkIns'] ?? []);
        coachingHistory =
            List<Map<String, dynamic>>.from(me['coachingHistory'] ?? []);
        careerPath = me['careerPath'] != null
            ? Map<String, dynamic>.from(me['careerPath'] as Map)
            : null;

        final kb = await _apiCall('/api/kb/articles');
        final fetched = List<Map<String, dynamic>>.from(kb['articles'] ?? []);
        if (kb['articles'] is List) {
          _cachedServerKb = fetched;
          await _prefs?.setString(
              'pag_cached_server_kb_v1', jsonEncode(_cachedServerKb));
          articles = mergeKbArticles(_localApprovedCustomKb, _cachedServerKb,
              _localKbAttachments, _deletedKbArticleIds);
        }
        lastKbSyncedAt = _formatClockNow();
        myPendingKbSubmissions = List<Map<String, dynamic>>.from(
            kb['myPendingKbSubmissions'] ??
                kb['myPendingSubmissions'] ??
                me['myPendingKbSubmissions'] ??
                []);
        myPendingKbEditSuggestions = List<Map<String, dynamic>>.from(
            kb['myPendingKbEditSuggestions'] ??
                me['myPendingKbEditSuggestions'] ??
                []);
        pendingKbApprovalCount =
            ((kb['pendingKbApprovalCount'] ?? me['pendingKbApprovalCount']) ??
                    0)
                as int;
        adminAlertCount =
            ((kb['adminAlertCount'] ?? me['adminAlertCount']) ?? 0) as int;

        final cult = await _apiCall('/api/culture/hub');
        if (cult['announcements'] is List) {
          _applyCloudPayloadToLocal({
            'announcements': cult['announcements'],
          });
        }

        final roleType = currentUser?['roleType'];
        if (roleType == 'admin' || roleType == 'manager') {
          managerHub = await _apiCall('/api/manager/hub');
          if (roleType == 'admin' && managerHub?['pendingKbApprovals'] is List) {
            pendingKbApprovalCount =
                (managerHub!['pendingKbApprovals'] as List).length;
          }
          workforceAnalytics = await _apiCall('/api/analytics/workforce');
        }
        if (roleType == 'admin') {
          adminOverview = await _apiCall('/api/admin/overview');
          if (adminOverview?['adminAlertCount'] is int) {
            adminAlertCount = adminOverview!['adminAlertCount'] as int;
          } else if (adminOverview?['adminAlerts'] is Map) {
            adminAlertCount =
                ((adminOverview!['adminAlerts'] as Map)['totalAlertCount'] ?? 0)
                    as int;
          }
        }
        notifyListeners();
        return;
      } catch (_) {
        // If token expired, clear
      }
    }

    if (_token.startsWith('local-session:')) {
      final uid = _token.substring('local-session:'.length);
      final match = _localUsers.where((u) => u['id'] == uid);
      if (match.isNotEmpty) {
        currentUser = Map<String, dynamic>.from(match.first);
        isGuestMode = false;
        _rebuildOfflineArticles();
        lastKbSyncedAt = _formatClockNow();
        myPendingKbSubmissions = _localPendingKb
            .where((p) => p['submittedByUserId'] == uid)
            .toList();
        myPendingKbEditSuggestions = _localKbEditSuggestions
            .where(
                (s) => s['submittedByUserId'] == uid && s['status'] == 'pending')
            .toList();
        pendingKbApprovalCount =
            currentUser!['roleType'] == 'admin' ? _localPendingKb.length : 0;
        careerPath = _defaultCareerPath();
        checkIns = _defaultCheckInsFor(currentUser!);
        if (currentUser!['roleType'] == 'admin' ||
            currentUser!['roleType'] == 'manager') {
          _buildLocalLeadershipViews();
        }
      }
    }
    notifyListeners();
  }

  Future<void> completeOnboardingSetup({
    required String location,
    required String startDate,
    required bool soldCarsBefore,
    required String soldWhere,
    required bool soldAtPrestonBefore,
    required String jobRole,
    required String supervisorName,
  }) async {
    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      await _apiCall('/api/onboarding/setup', method: 'POST', body: {
        'location': location,
        'startDate': startDate,
        'soldCarsBefore': soldCarsBefore,
        'soldWhere': soldWhere,
        'soldAtPrestonBefore': soldAtPrestonBefore,
        'jobRole': jobRole,
        'supervisorName': supervisorName,
      });
      await refreshSession();
      return;
    }

    final idx = _localUsers.indexWhere((u) => u['id'] == currentUser?['id']);
    if (idx >= 0) {
      _localUsers[idx]['location'] = location;
      _localUsers[idx]['startDate'] = startDate;
      _localUsers[idx]['soldCarsBefore'] = soldCarsBefore;
      _localUsers[idx]['soldWhere'] = soldWhere;
      _localUsers[idx]['soldAtPrestonBefore'] = soldAtPrestonBefore;
      _localUsers[idx]['jobRole'] = jobRole;
      _localUsers[idx]['supervisorName'] = supervisorName;
      _localUsers[idx]['onboardingCompleted'] = true;
      _localUsers[idx]['cloudSyncedUser'] = true;
      _localUsers[idx]['updatedAt'] = DateTime.now().toUtc().toIso8601String();
      _localUsers[idx]['systemAccess'] = {
        'crm': {'label': 'CDK Modern Retail CRM & VinSolutions', 'status': 'Provisioned'},
        'dms': {'label': 'CDK Drive / Dealertrack / AutoFi', 'status': 'Provisioned'},
        'dialer': {'label': 'PAG Cloud Sales Dialer', 'status': 'Active'},
        'callRecording': {'label': 'Recorded-Line QA', 'status': 'Active'},
      };
      _saveLocalState();
      await _pushDirectoryDeltaToCloud(users: [_localUsers[idx]]);
    }
    await refreshSession();
  }

  // =========================================================
  // DEVICE FILE PICKER / SAVER & KB RECORD ATTACHMENTS
  // =========================================================
  Future<List<Map<String, dynamic>>> pickFilesFromDevice() async {
    final dynamic rawList = await _filesChannel.invokeMethod('pickFiles');
    if (rawList is! List) return [];
    final picked = <Map<String, dynamic>>[];
    for (final item in rawList) {
      if (item is Map) {
        final m = Map<String, dynamic>.from(item);
        final sizeBytes = (m['sizeBytes'] is int)
            ? (m['sizeBytes'] as int)
            : int.tryParse((m['sizeBytes'] ?? '0').toString()) ?? 0;
        picked.add({
          'fileName': (m['fileName'] ?? 'attachment.bin').toString(),
          'mimeType': (m['mimeType'] ?? 'application/octet-stream').toString(),
          'sizeBytes': sizeBytes,
          'sizeLabel': formatBytesLabel(sizeBytes),
          'dataUrl': (m['dataUrl'] ?? '').toString(),
          'textExcerpt': (m['textExcerpt'] ?? '').toString(),
        });
      }
    }
    return picked;
  }

  Future<Map<String, dynamic>> fetchFullKbAttachment(
    Map<String, dynamic> attMeta,
  ) async {
    if ((attMeta['dataUrl'] ?? '').toString().isNotEmpty) {
      return attMeta;
    }

    String assetPath = (attMeta['assetPath'] ?? '').toString();
    final staticPath = (attMeta['staticPath'] ?? '').toString();
    if (assetPath.isEmpty && staticPath.startsWith('kb_files/')) {
      assetPath = 'assets/$staticPath';
    }
    if (assetPath.isNotEmpty) {
      try {
        final byteData = await rootBundle.load(assetPath);
        final bytes = byteData.buffer.asUint8List(
          byteData.offsetInBytes,
          byteData.lengthInBytes,
        );
        final mime =
            (attMeta['mimeType'] ?? 'application/octet-stream').toString();
        return {
          ...attMeta,
          'sizeBytes': bytes.length,
          'sizeLabel': formatBytesLabel(bytes.length),
          'dataUrl': 'data:$mime;base64,${base64Encode(bytes)}',
        };
      } catch (_) {}
    }

    final attId = (attMeta['id'] ?? '').toString();
    if (attId.isEmpty) return attMeta;

    Iterable<Map<String, dynamic>> localMatch =
        _localKbAttachments.where((a) => a['id']?.toString() == attId);
    if (localMatch.isNotEmpty) {
      final cachedDataUrl = _readLocalAttachmentDataUrl(localMatch.first);
      if (cachedDataUrl.isNotEmpty) {
        return {
          ...localMatch.first,
          'dataUrl': cachedDataUrl,
        };
      }
    }

    final inlineFallback = (attMeta['inlineDataUrl'] ??
            (localMatch.isNotEmpty ? localMatch.first['inlineDataUrl'] : '') ??
            '')
        .toString();
    if (inlineFallback.isNotEmpty) {
      return {
        ...attMeta,
        'dataUrl': inlineFallback,
      };
    }

    String resolveCloudUrl() {
      return (attMeta['cloudUrl'] ??
              attMeta['externalUrl'] ??
              (localMatch.isNotEmpty
                  ? (localMatch.first['cloudUrl'] ??
                      localMatch.first['externalUrl'])
                  : '') ??
              '')
          .toString()
          .trim();
    }

    var cloudUrl = resolveCloudUrl();
    // If cloudUrl is currently blank on this device, pull latest Cloud KB snapshot + deltas immediately!
    if (cloudUrl.isEmpty) {
      try {
        await _pullAndMergeCloudKb(fullSync: true);
        localMatch =
            _localKbAttachments.where((a) => a['id']?.toString() == attId);
        if (localMatch.isNotEmpty) {
          final newlyCached = _readLocalAttachmentDataUrl(localMatch.first);
          if (newlyCached.isNotEmpty) {
            return {
              ...localMatch.first,
              'dataUrl': newlyCached,
            };
          }
        }
        cloudUrl = resolveCloudUrl();
      } catch (_) {}
    }

    if (cloudUrl.isNotEmpty) {
      try {
        final resp = await http
            .get(Uri.parse(cloudUrl))
            .timeout(const Duration(seconds: 35));
        if (resp.statusCode == 200 && resp.bodyBytes.isNotEmpty) {
          Uint8List finalBytes = resp.bodyBytes;
          var mime = (attMeta['mimeType'] ??
                  resp.headers['content-type'] ??
                  'application/octet-stream')
              .toString();

          // Transparently reassemble multi-part chunked attachments (pag_kb_chunked_file_v1) for >2MB files
          if (finalBytes.isNotEmpty &&
              finalBytes.length < 65536 &&
              finalBytes[0] == 0x7B) {
            try {
              final maybeManifest = jsonDecode(utf8.decode(finalBytes));
              if (maybeManifest is Map &&
                  maybeManifest['type'] == 'pag_kb_chunked_file_v1' &&
                  maybeManifest['chunks'] is List &&
                  (maybeManifest['chunks'] as List).isNotEmpty) {
                final builder = BytesBuilder(copy: false);
                var allOk = true;
                for (final rawChunkUrl in maybeManifest['chunks'] as List) {
                  final cUrl = (rawChunkUrl ?? '').toString().trim();
                  if (cUrl.isEmpty) {
                    allOk = false;
                    break;
                  }
                  final cResp = await http
                      .get(Uri.parse(cUrl))
                      .timeout(const Duration(seconds: 40));
                  if (cResp.statusCode != 200 || cResp.bodyBytes.isEmpty) {
                    allOk = false;
                    break;
                  }
                  builder.add(cResp.bodyBytes);
                }
                if (allOk) {
                  finalBytes = builder.takeBytes();
                  final mMime = (maybeManifest['mimeType'] ?? '').toString();
                  if (mMime.isNotEmpty) mime = mMime;
                } else {
                  finalBytes = Uint8List(0);
                }
              }
            } catch (_) {
              // Raw file beginning with '{' (e.g. JSON file) — keep finalBytes as-is
            }
          }

          if (finalBytes.isNotEmpty) {
            final downloadedDataUrl =
                'data:$mime;base64,${base64Encode(finalBytes)}';
            _cacheLocalAttachmentDataUrl(attId, downloadedDataUrl);
            final localIdx = _localKbAttachments
                .indexWhere((a) => a['id']?.toString() == attId);
            if (localIdx >= 0) {
              if (downloadedDataUrl.length <= 90000) {
                _localKbAttachments[localIdx]['dataUrl'] = downloadedDataUrl;
              } else {
                _localKbAttachments[localIdx].remove('dataUrl');
              }
              _saveLocalState();
            }
            return {
              ...attMeta,
              'sizeBytes': finalBytes.length,
              'sizeLabel': formatBytesLabel(finalBytes.length),
              'dataUrl': downloadedDataUrl,
            };
          }
        }
      } catch (_) {}
    }

    if (await checkBackendReachability() &&
        !_token.startsWith('local-session:')) {
      final res = await _apiCall(
        '/api/kb/attachments/${Uri.encodeComponent(attId)}?format=json',
        timeout: const Duration(seconds: 35),
      );
      if (res['attachment'] is Map) {
        return Map<String, dynamic>.from(res['attachment'] as Map);
      }
    }
    return attMeta;
  }

  Future<bool> saveAttachmentToDevice(Map<String, dynamic> attachment) async {
    final full = await fetchFullKbAttachment(attachment);
    final dataUrl = (full['dataUrl'] ?? '').toString();
    if (dataUrl.isEmpty) {
      final fname = (attachment['fileName'] ?? 'this document').toString();
      throw Exception(
          'Unable to download "$fname" right now. Tap Sync Now or re-attach the file if the original upload was interrupted.');
    }
    final ok = await _filesChannel.invokeMethod('saveFile', {
      'fileName': (full['fileName'] ?? 'attachment.bin').toString(),
      'mimeType': (full['mimeType'] ?? 'application/octet-stream').toString(),
      'dataUrl': dataUrl,
    });
    return ok == true;
  }

  Future<bool> saveKbGuideTextToDevice(Map<String, dynamic> art) async {
    final rawTitle = (art['title'] ?? 'knowledge-guide').toString();
    final slug = rawTitle
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
        .replaceAll(RegExp(r'^-+|-+$'), '');
    final fileName = '${slug.isEmpty ? 'knowledge-guide' : slug}.md';
    final text = '# $rawTitle\n'
        'Categories: ${art['category'] ?? ''}\n'
        'Uploaded / Updated: ${formatKbDate(art)}\n'
        'Source: ${art['source'] ?? 'Preston Automotive Group Knowledge Base'}\n\n'
        '## Quick Direct Answer\n'
        '${art['directAnswer'] ?? ''}\n\n'
        '## Full Step-by-Step Guide\n'
        '${art['content'] ?? art['directAnswer'] ?? ''}\n';
    final bytes = utf8.encode(text);
    final ok = await _filesChannel.invokeMethod('saveFile', {
      'fileName': fileName,
      'mimeType': 'text/markdown',
      'dataUrl': 'data:text/markdown;base64,${base64Encode(bytes)}',
    });
    return ok == true;
  }

  List<Map<String, dynamic>> _persistOfflineAttachmentsForArticle({
    required String articleId,
    required List<Map<String, dynamic>> attachments,
    required String uploadedByName,
    required String uploadedByUserId,
  }) {
    final nowIso = DateTime.now().toIso8601String();
    final createdMetas = <Map<String, dynamic>>[];
    for (var i = 0; i < attachments.length; i++) {
      final raw = attachments[i];
      final dataUrl = (raw['dataUrl'] ?? '').toString();
      if (dataUrl.isEmpty) continue;
      final sizeBytes = (raw['sizeBytes'] is int)
          ? (raw['sizeBytes'] as int)
          : int.tryParse((raw['sizeBytes'] ?? '0').toString()) ?? 0;
      final id =
          'kb-att-${DateTime.now().millisecondsSinceEpoch}-$i-${Random().nextInt(9999)}';
      _cacheLocalAttachmentDataUrl(id, dataUrl);
      final fullRecord = <String, dynamic>{
        'id': id,
        'articleId': articleId,
        'fileName': (raw['fileName'] ?? 'attachment.bin').toString(),
        'mimeType': (raw['mimeType'] ?? 'application/octet-stream').toString(),
        'sizeBytes': sizeBytes,
        'sizeLabel': formatBytesLabel(sizeBytes),
        if (dataUrl.length <= 90000 || kIsWeb) 'dataUrl': dataUrl,
        'textExcerpt': (raw['textExcerpt'] ?? '').toString(),
        'uploadedByUserId': uploadedByUserId,
        'uploadedByName': uploadedByName,
        'createdAt': nowIso,
        'uploadedDateLabel': formatIsoDate(nowIso),
      };
      _localKbAttachments.insert(0, fullRecord);
      final meta = Map<String, dynamic>.from(fullRecord)..remove('dataUrl');
      createdMetas.add(meta);
    }
    return createdMetas;
  }

  Future<Map<String, dynamic>> addAttachmentsToKbRecord({
    required String articleId,
    required List<Map<String, dynamic>> attachments,
    String guestName = '',
  }) async {
    if (attachments.isEmpty) {
      throw Exception('Please select at least one file to attach.');
    }

    if (await checkBackendReachability() &&
        !_token.startsWith('local-session:')) {
      final res = await _apiCall(
        '/api/kb/articles/${Uri.encodeComponent(articleId)}/attachments',
        method: 'POST',
        timeout: const Duration(seconds: 25),
        body: {
          'attachments': attachments,
          if (guestName.trim().isNotEmpty) 'guestName': guestName.trim(),
        },
      );
      if (res['articles'] is List) {
        articles = List<Map<String, dynamic>>.from(res['articles'] as List);
        _cachedServerKb = articles;
        await _prefs?.setString(
            'pag_cached_server_kb_v1', jsonEncode(_cachedServerKb));
      } else {
        await syncKnowledgeBaseNow(silent: true);
      }
      if (res['myPendingKbSubmissions'] is List) {
        myPendingKbSubmissions = List<Map<String, dynamic>>.from(
            res['myPendingKbSubmissions'] as List);
      }
      final roleType = currentUser?['roleType'];
      if (roleType == 'admin' || roleType == 'manager') {
        managerHub = await _apiCall('/api/manager/hub');
      }
      if (roleType == 'admin') {
        adminOverview = await _apiCall('/api/admin/overview');
      }
      lastKbSyncedAt = _formatClockNow();
      notifyListeners();
      return res;
    }

    final user = currentUser ?? {};
    final uploaderName =
        (user['name'] ?? guestName.trim()).toString().trim().isNotEmpty
            ? (user['name'] ?? guestName.trim()).toString().trim()
            : 'Team Member (Guest)';
    final added = _persistOfflineAttachmentsForArticle(
      articleId: articleId,
      attachments: attachments,
      uploadedByName: uploaderName,
      uploadedByUserId: (user['id'] ?? '').toString(),
    );

    final nowIso = DateTime.now().toIso8601String();
    Map<String, dynamic>? pushedArt;
    final customIdx =
        _localApprovedCustomKb.indexWhere((a) => a['id'] == articleId);
    if (customIdx >= 0) {
      _localApprovedCustomKb[customIdx]['updatedAt'] = nowIso;
      _localApprovedCustomKb[customIdx]['uploadedDateLabel'] =
          formatIsoDate(nowIso);
      pushedArt = Map<String, dynamic>.from(_localApprovedCustomKb[customIdx]);
    }
    final pendingIdx = _localPendingKb.indexWhere((p) => p['id'] == articleId);
    if (pendingIdx >= 0) {
      _localPendingKb[pendingIdx]['updatedAt'] = nowIso;
      _localPendingKb[pendingIdx]['uploadedDateLabel'] = formatIsoDate(nowIso);
      pushedArt = Map<String, dynamic>.from(_localPendingKb[pendingIdx]);
    }

    _rebuildOfflineArticles();
    if (user['id'] != null) {
      myPendingKbSubmissions = _localPendingKb
          .where((p) => p['submittedByUserId'] == user['id'])
          .toList();
    }
    lastKbSyncedAt = _formatClockNow();
    _saveLocalState();
    _buildLocalLeadershipViews();
    notifyListeners();

    await _pushKbDeltaToCloud(
      kbAttachments: added,
      customKbArticles: pushedArt != null ? [pushedArt] : const [],
    );

    final updatedArt = articles.firstWhere(
      (a) => a['id'].toString() == articleId,
      orElse: () => _localPendingKb.firstWhere(
        (p) => p['id'].toString() == articleId,
        orElse: () => <String, dynamic>{'id': articleId},
      ),
    );
    return {
      'ok': true,
      'addedAttachments': added,
      'article': updatedArt,
    };
  }

  Future<void> deleteKbAttachment(String articleId, String attachmentId) async {
    if (await checkBackendReachability() &&
        !_token.startsWith('local-session:')) {
      final res = await _apiCall(
        '/api/kb/articles/${Uri.encodeComponent(articleId)}/attachments/${Uri.encodeComponent(attachmentId)}',
        method: 'DELETE',
      );
      if (res['articles'] is List) {
        articles = List<Map<String, dynamic>>.from(res['articles'] as List);
        _cachedServerKb = articles;
        await _prefs?.setString(
            'pag_cached_server_kb_v1', jsonEncode(_cachedServerKb));
      } else {
        await syncKnowledgeBaseNow(silent: true);
      }
      if (res['myPendingKbSubmissions'] is List) {
        myPendingKbSubmissions = List<Map<String, dynamic>>.from(
            res['myPendingKbSubmissions'] as List);
      }
      lastKbSyncedAt = _formatClockNow();
      notifyListeners();
      return;
    }

    final delNow = DateTime.now().toIso8601String();
    _deletedKbAttachmentIds[attachmentId] = delNow;
    _deleteLocalCachedAttachmentFile(attachmentId);
    _localKbAttachments.removeWhere((a) => a['id']?.toString() == attachmentId);
    _rebuildOfflineArticles();
    if (currentUser?['id'] != null) {
      myPendingKbSubmissions = _localPendingKb
          .where((p) => p['submittedByUserId'] == currentUser!['id'])
          .toList();
    }
    lastKbSyncedAt = _formatClockNow();
    _saveLocalState();
    _buildLocalLeadershipViews();
    notifyListeners();
    await _pushKbDeltaToCloud(
      deletedKbAttachmentIds: {attachmentId: delNow},
    );
  }

  // =========================================================
  // NATURAL LANGUAGE KB Q&A, KB SUBMISSIONS, EDIT SUGGESTIONS, FAVORITES, MODULES & ROLEPLAY
  // =========================================================
  Future<Map<String, dynamic>> submitKbEntry({
    required String title,
    String category = '',
    List<String>? categories,
    required String tags,
    required String directAnswer,
    required String content,
    String guestName = '',
    List<Map<String, dynamic>> attachments = const [],
  }) async {
    final parsedTags = tags
        .split(',')
        .map((t) => t.trim())
        .where((t) => t.isNotEmpty)
        .toList();
    final effectiveCategories = (categories != null && categories.isNotEmpty)
        ? categories.map((c) => c.trim()).where((c) => c.isNotEmpty).toSet().toList()
        : (category.trim().isNotEmpty
            ? category.split('•').map((c) => c.trim()).where((c) => c.isNotEmpty).toSet().toList()
            : <String>['CRM & Systems']);
    final categoryLabel = effectiveCategories.join(' • ');

    if (await checkBackendReachability() && !_token.startsWith('local-session:')) {
      final res = await _apiCall(
        '/api/kb/submit',
        method: 'POST',
        timeout: const Duration(seconds: 25),
        body: {
          'title': title,
          'categories': effectiveCategories,
          'category': categoryLabel,
          'tags': parsedTags,
          'directAnswer': directAnswer,
          'content': content,
          if (guestName.trim().isNotEmpty) 'guestName': guestName.trim(),
          if (attachments.isNotEmpty) 'attachments': attachments,
        },
      );
      if (res['articles'] is List) {
        articles = List<Map<String, dynamic>>.from(res['articles'] as List);
        _cachedServerKb = articles;
        await _prefs?.setString(
            'pag_cached_server_kb_v1', jsonEncode(_cachedServerKb));
      } else {
        await syncKnowledgeBaseNow(silent: true);
      }
      lastKbSyncedAt = _formatClockNow();
      final pendingList =
          res['myPendingKbSubmissions'] ?? res['myPendingSubmissions'];
      if (pendingList is List) {
        myPendingKbSubmissions = List<Map<String, dynamic>>.from(pendingList);
      }
      if (res['pendingKbApprovalCount'] != null) {
        pendingKbApprovalCount = res['pendingKbApprovalCount'] as int;
      }
      if (res['adminAlertCount'] is int) {
        adminAlertCount = res['adminAlertCount'] as int;
      }
      final roleType = currentUser?['roleType'];
      if (roleType == 'admin' || roleType == 'manager') {
        managerHub = await _apiCall('/api/manager/hub');
      }
      if (roleType == 'admin') {
        adminOverview = await _apiCall('/api/admin/overview');
      }
      notifyListeners();
      return res;
    }

    final user = currentUser ?? {};
    final isAdmin = user['roleType'] == 'admin';
    final submitterName = (user['name'] ?? guestName.trim()).toString().trim().isNotEmpty
        ? (user['name'] ?? guestName.trim()).toString().trim()
        : 'Team Member (Guest)';
    final nowIso = DateTime.now().toIso8601String();
    final newId = 'kb-custom-${DateTime.now().millisecondsSinceEpoch}';
    final attachedMetas = attachments.isNotEmpty
        ? _persistOfflineAttachmentsForArticle(
            articleId: newId,
            attachments: attachments,
            uploadedByName: submitterName,
            uploadedByUserId: (user['id'] ?? '').toString(),
          )
        : <Map<String, dynamic>>[];

    final entry = <String, dynamic>{
      'id': newId,
      'title': title,
      'category': categoryLabel,
      'categories': effectiveCategories,
      'section': effectiveCategories.any((c) =>
              c.toLowerCase().contains('culture') ||
              c.toLowerCase().contains('handbook') ||
              c.toLowerCase().contains('compliance'))
          ? 'culture'
          : 'sales',
      'source': isAdmin
          ? 'PAG Admin Official Update ($submitterName)'
          : 'Team Contribution ($submitterName • ${user['location'] ?? 'PAG'})',
      'tags': parsedTags,
      'directAnswer': directAnswer,
      'content': content,
      'status': isAdmin ? 'approved' : 'pending_approval',
      'submittedByUserId': user['id'] ?? '',
      'submittedByName': submitterName,
      'submittedByEmail': user['email'] ?? '',
      'submittedByRole': user['jobRole'] ?? (currentUser == null ? 'Guest (Skipped Login)' : 'Team Member'),
      'submittedByLocation': user['location'] ?? 'Preston Automotive Group',
      'createdAt': nowIso,
      'uploadedAt': nowIso,
      'updatedAt': nowIso,
      'uploadedDateLabel': formatIsoDate(nowIso),
      'attachments': attachedMetas,
      'attachmentCount': attachedMetas.length,
    };

    if (isAdmin) {
      _localApprovedCustomKb.insert(0, entry);
      _rebuildOfflineArticles();
      lastKbSyncedAt = _formatClockNow();
      _saveLocalState();
      _buildLocalLeadershipViews();
      notifyListeners();
      await _pushKbDeltaToCloud(
        customKbArticles: [entry],
        kbAttachments: attachedMetas,
      );
      return {
        'ok': true,
        'publishedImmediately': true,
        'article': entry,
        'notifiedAdminsCount': 0,
      };
    }

    _localPendingKb.insert(0, entry);
    _rebuildOfflineArticles();
    final admins = _localUsers
        .where((u) => u['roleType'] == 'admin' && u['status'] == 'active')
        .toList();
    for (final adm in admins) {
      _localOutbox.insert(0, {
        'channel': 'email',
        'recipient': adm['email'],
        'category': 'kb_approval_request',
        'subject': '[Action Required] Approve New KB Entry: $title',
        'body':
            '$submitterName submitted "$title" (${attachedMetas.length} attached file(s)) on the Ask KB page. Review & approve in Admin Alerts or the Manager page.',
      });
    }
    if (user['id'] != null) {
      myPendingKbSubmissions = _localPendingKb
          .where((p) => p['submittedByUserId'] == user['id'])
          .toList();
    }
    _saveLocalState();
    _buildLocalLeadershipViews();
    notifyListeners();
    await _pushKbDeltaToCloud(
      customKbArticles: [entry],
      kbAttachments: attachedMetas,
    );
    return {
      'ok': true,
      'publishedImmediately': false,
      'article': entry,
      'notifiedAdminsCount': admins.length,
    };
  }

  Future<void> reviewKbSubmission(String articleId, String action) async {
    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      final res = await _apiCall(
        '/api/kb/submissions/$articleId/review',
        method: 'POST',
        body: {'action': action},
      );
      if (res['hub'] is Map) {
        managerHub = Map<String, dynamic>.from(res['hub'] as Map);
      }
      if (res['articles'] is List) {
        articles = List<Map<String, dynamic>>.from(res['articles'] as List);
        _cachedServerKb = articles;
        await _prefs?.setString(
            'pag_cached_server_kb_v1', jsonEncode(_cachedServerKb));
      }
      lastKbSyncedAt = _formatClockNow();
      pendingKbApprovalCount = (res['pendingKbApprovalCount'] ?? 0) as int;
      if (currentUser?['roleType'] == 'admin') {
        adminOverview = await _apiCall('/api/admin/overview');
        if (adminOverview?['adminAlertCount'] is int) {
          adminAlertCount = adminOverview!['adminAlertCount'] as int;
        }
      }
      notifyListeners();
      return;
    }

    final idx = _localPendingKb.indexWhere((p) => p['id'] == articleId);
    if (idx >= 0) {
      final entry = Map<String, dynamic>.from(_localPendingKb.removeAt(idx));
      final nowIso = DateTime.now().toIso8601String();
      entry['status'] = action == 'approve' ? 'approved' : 'rejected';
      entry['reviewedByName'] = currentUser?['name'] ?? 'Admin';
      entry['reviewedAt'] = nowIso;
      entry['updatedAt'] = nowIso;
      entry['uploadedDateLabel'] = formatIsoDate(nowIso);
      if (action == 'approve') {
        _localApprovedCustomKb.removeWhere((a) => a['id'] == entry['id']);
        _localApprovedCustomKb.insert(0, entry);
      }
      _rebuildOfflineArticles();
      lastKbSyncedAt = _formatClockNow();
      pendingKbApprovalCount =
          currentUser?['roleType'] == 'admin' ? _localPendingKb.length : 0;
      _saveLocalState();
      _buildLocalLeadershipViews();
      notifyListeners();
      await _pushKbDeltaToCloud(
        customKbArticles: [entry],
      );
    }
  }

  Future<Map<String, dynamic>> suggestKbEdit({
    required String articleId,
    required String proposedTitle,
    required List<String> proposedCategories,
    required String proposedTags,
    required String proposedDirectAnswer,
    required String proposedContent,
    required String reason,
    String guestName = '',
    List<Map<String, dynamic>> attachments = const [],
  }) async {
    final parsedTags = proposedTags
        .split(',')
        .map((t) => t.trim())
        .where((t) => t.isNotEmpty)
        .toList();
    final cleanCats = proposedCategories
        .map((c) => c.trim())
        .where((c) => c.isNotEmpty)
        .toSet()
        .toList();
    final effectiveCats = cleanCats.isNotEmpty ? cleanCats : ['CRM & Systems'];

    if (await checkBackendReachability() && !_token.startsWith('local-session:')) {
      final res = await _apiCall(
        '/api/kb/articles/${Uri.encodeComponent(articleId)}/suggest-edit',
        method: 'POST',
        timeout: const Duration(seconds: 25),
        body: {
          'proposedTitle': proposedTitle.trim(),
          'proposedCategories': effectiveCats,
          'proposedTags': parsedTags,
          'proposedDirectAnswer': proposedDirectAnswer.trim(),
          'proposedContent': proposedContent.trim().isEmpty
              ? proposedDirectAnswer.trim()
              : proposedContent.trim(),
          'reason': reason.trim(),
          if (guestName.trim().isNotEmpty) 'guestName': guestName.trim(),
          if (attachments.isNotEmpty) 'attachments': attachments,
        },
      );
      if (attachments.isNotEmpty) {
        await syncKnowledgeBaseNow(silent: true);
      }
      if (res['myPendingKbEditSuggestions'] is List) {
        myPendingKbEditSuggestions = List<Map<String, dynamic>>.from(
            res['myPendingKbEditSuggestions'] as List);
      }
      if (res['adminAlertCount'] is int) {
        adminAlertCount = res['adminAlertCount'] as int;
      }
      if (currentUser?['roleType'] == 'admin') {
        adminOverview = await _apiCall('/api/admin/overview');
      }
      notifyListeners();
      return res;
    }

    final target = articles.firstWhere(
      (a) => a['id'].toString() == articleId,
      orElse: () => throw Exception('Target Knowledge Base entry not found.'),
    );
    final user = currentUser ?? {};
    final submitterName = (user['name'] ?? guestName.trim()).toString().trim().isNotEmpty
        ? (user['name'] ?? guestName.trim()).toString().trim()
        : 'Team Member (Guest)';
    var suggestAttMetas = <Map<String, dynamic>>[];
    if (attachments.isNotEmpty) {
      suggestAttMetas = _persistOfflineAttachmentsForArticle(
        articleId: articleId,
        attachments: attachments,
        uploadedByName: submitterName,
        uploadedByUserId: (user['id'] ?? '').toString(),
      );
      _rebuildOfflineArticles();
    }
    final nowIso = DateTime.now().toIso8601String();
    final suggestion = <String, dynamic>{
      'id': 'kb-edit-${DateTime.now().millisecondsSinceEpoch}',
      'articleId': articleId,
      'originalTitle': target['title'],
      'currentTitle': target['title'],
      'currentDirectAnswer': target['directAnswer'] ?? '',
      'currentContent': target['content'] ?? '',
      'currentUpdatedDateLabel': formatKbDate(target),
      'proposedTitle': proposedTitle.trim(),
      'proposedCategories': effectiveCats,
      'proposedCategory': effectiveCats.join(' • '),
      'proposedTags': parsedTags,
      'proposedDirectAnswer': proposedDirectAnswer.trim(),
      'proposedContent': proposedContent.trim().isEmpty
          ? proposedDirectAnswer.trim()
          : proposedContent.trim(),
      'reason': reason.trim(),
      'status': 'pending',
      'submittedByUserId': user['id'] ?? '',
      'submittedByName': submitterName,
      'submittedByEmail': user['email'] ?? '',
      'submittedByRole': user['jobRole'] ??
          (currentUser == null ? 'Guest (Skipped Login)' : 'Employee'),
      'submittedByLocation': user['location'] ?? 'Preston Automotive Group',
      'createdAt': nowIso,
      'uploadedDateLabel': formatIsoDate(nowIso),
    };
    _localKbEditSuggestions.insert(0, suggestion);

    final admins = _localUsers
        .where((u) => u['roleType'] == 'admin' && u['status'] == 'active')
        .toList();
    for (final adm in admins) {
      _localOutbox.insert(0, {
        'channel': 'email',
        'recipient': adm['email'],
        'category': 'kb_edit_suggestion',
        'subject': '[Admin Alert] Suggested KB/SOP Edit: ${target['title']}',
        'body':
            '$submitterName suggested an update to "${target['title']}". Reason: ${reason.trim()}',
        'createdAt': nowIso,
      });
    }
    if (user['id'] != null) {
      myPendingKbEditSuggestions = _localKbEditSuggestions
          .where((s) =>
              s['submittedByUserId'] == user['id'] && s['status'] == 'pending')
          .toList();
    }
    _saveLocalState();
    _buildLocalLeadershipViews();
    notifyListeners();
    await _pushKbDeltaToCloud(
      kbEditSuggestions: [suggestion],
      kbAttachments: suggestAttMetas,
    );
    return {
      'ok': true,
      'suggestion': suggestion,
      'notifiedAdminCount': admins.length,
    };
  }

  Future<void> reviewKbEditSuggestion(String suggestionId, String action) async {
    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      final res = await _apiCall(
        '/api/kb/edit-suggestions/${Uri.encodeComponent(suggestionId)}/review',
        method: 'POST',
        body: {'action': action},
      );
      if (res['articles'] is List) {
        articles = List<Map<String, dynamic>>.from(res['articles'] as List);
        _cachedServerKb = articles;
        await _prefs?.setString(
            'pag_cached_server_kb_v1', jsonEncode(_cachedServerKb));
      } else {
        await syncKnowledgeBaseNow(silent: true);
      }
      lastKbSyncedAt = _formatClockNow();
      adminOverview = await _apiCall('/api/admin/overview');
      if (adminOverview?['adminAlertCount'] is int) {
        adminAlertCount = adminOverview!['adminAlertCount'] as int;
      } else if (res['adminAlertCount'] is int) {
        adminAlertCount = res['adminAlertCount'] as int;
      }
      notifyListeners();
      return;
    }

    final idx =
        _localKbEditSuggestions.indexWhere((s) => s['id'] == suggestionId);
    if (idx < 0) return;
    final sug = Map<String, dynamic>.from(_localKbEditSuggestions[idx]);
    final nowIso = DateTime.now().toIso8601String();
    sug['status'] = action == 'approve' ? 'approved' : 'rejected';
    sug['reviewedByName'] = currentUser?['name'] ?? 'Administrator';
    sug['reviewedAt'] = nowIso;
    _localKbEditSuggestions[idx] = sug;

    Map<String, dynamic>? approvedUpdatedEntry;
    if (action == 'approve') {
      final targetId = sug['articleId'].toString();
      final existingTarget = articles.firstWhere(
        (a) => a['id'].toString() == targetId,
        orElse: () => <String, dynamic>{},
      );
      final cats = List<String>.from(sug['proposedCategories'] ?? ['CRM & Systems']);
      final baseSource = (existingTarget['source'] ?? 'Preston Knowledge Base')
          .toString()
          .replaceAll(RegExp(r'\s*•\s*Updated.*$'), '');
      final updatedEntry = <String, dynamic>{
        ...existingTarget,
        'id': targetId,
        'title': sug['proposedTitle'],
        'categories': cats,
        'category': cats.join(' • '),
        'tags': List<String>.from(sug['proposedTags'] ?? []),
        'directAnswer': sug['proposedDirectAnswer'],
        'content': sug['proposedContent'] ?? sug['proposedDirectAnswer'],
        'source': '$baseSource • Updated by ${sug['submittedByName']}',
        'status': 'approved',
        'uploadedAt': existingTarget['uploadedAt'] ?? existingTarget['createdAt'] ?? nowIso,
        'createdAt': existingTarget['createdAt'] ?? existingTarget['uploadedAt'] ?? nowIso,
        'reviewedAt': nowIso,
        'updatedAt': nowIso,
        'uploadedDateLabel': formatIsoDate(nowIso),
      };
      _localApprovedCustomKb.removeWhere((a) => a['id'].toString() == targetId);
      _localApprovedCustomKb.insert(0, updatedEntry);
      approvedUpdatedEntry = updatedEntry;
    }

    _rebuildOfflineArticles();
    lastKbSyncedAt = _formatClockNow();
    _saveLocalState();
    _buildLocalLeadershipViews();
    notifyListeners();
    await _pushKbDeltaToCloud(
      kbEditSuggestions: [sug],
      customKbArticles:
          approvedUpdatedEntry != null ? [approvedUpdatedEntry] : const [],
    );
  }

  Future<void> adminDeleteKbArticle(String articleId) async {
    final id = articleId.trim();
    if (id.isEmpty) {
      throw Exception('Valid Knowledge Base entry ID is required.');
    }
    if (currentUser?['roleType'] != 'admin') {
      throw Exception(
          'Administrator privileges are required to delete Knowledge Base entries.');
    }

    final delNow = DateTime.now().toUtc().toIso8601String();
    final attTombstones = <String, String>{};
    for (final att in _localKbAttachments) {
      if (att['articleId']?.toString() == id) {
        final attId = (att['id'] ?? '').toString();
        if (attId.isNotEmpty) {
          attTombstones[attId] = delNow;
        }
      }
    }

    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      final res = await _apiCall(
        '/api/kb/articles/${Uri.encodeComponent(id)}',
        method: 'DELETE',
      );
      _deletedKbArticleIds[id] = delNow;
      _deletedKbAttachmentIds.addAll(attTombstones);
      _localKbAttachments.removeWhere((a) => a['articleId']?.toString() == id);
      _localApprovedCustomKb.removeWhere((a) => a['id']?.toString() == id);
      _localPendingKb.removeWhere((p) => p['id']?.toString() == id);
      _localKbEditSuggestions.removeWhere(
          (s) => s['articleId']?.toString() == id && s['status'] == 'pending');
      favorites.removeWhere((f) =>
          f['itemType']?.toString() == 'kb_article' &&
          f['itemId']?.toString() == id);

      if (res['articles'] is List) {
        _cachedServerKb = List<Map<String, dynamic>>.from(res['articles']);
        await _prefs?.setString(
            'pag_cached_server_kb_v1', jsonEncode(_cachedServerKb));
        articles = mergeKbArticles(_localApprovedCustomKb, _cachedServerKb,
            _localKbAttachments, _deletedKbArticleIds);
      } else {
        _rebuildOfflineArticles();
      }
      if (res['pendingKbApprovalCount'] is int) {
        pendingKbApprovalCount = res['pendingKbApprovalCount'] as int;
      }
      if (res['adminAlertCount'] is int) {
        adminAlertCount = res['adminAlertCount'] as int;
      }
      try {
        adminOverview = await _apiCall('/api/admin/overview');
        managerHub = await _apiCall('/api/manager/hub');
      } catch (_) {}
      lastKbSyncedAt = _formatClockNow();
      _saveLocalState();
      notifyListeners();
      await _pushKbDeltaToCloud(
        deletedKbArticleIds: {id: delNow},
        deletedKbAttachmentIds: attTombstones,
      );
      return;
    }

    _deletedKbArticleIds[id] = delNow;
    _deletedKbAttachmentIds.addAll(attTombstones);
    _localKbAttachments.removeWhere((a) => a['articleId']?.toString() == id);
    _localApprovedCustomKb.removeWhere((a) => a['id']?.toString() == id);
    _localPendingKb.removeWhere((p) => p['id']?.toString() == id);
    _localKbEditSuggestions.removeWhere(
        (s) => s['articleId']?.toString() == id && s['status'] == 'pending');
    favorites.removeWhere((f) =>
        f['itemType']?.toString() == 'kb_article' &&
        f['itemId']?.toString() == id);

    _rebuildOfflineArticles();
    lastKbSyncedAt = _formatClockNow();
    _saveLocalState();
    _buildLocalLeadershipViews();
    notifyListeners();
    await _pushKbDeltaToCloud(
      deletedKbArticleIds: {id: delNow},
      deletedKbAttachmentIds: attTombstones,
    );
  }

  static String get defaultBuiltInGeminiKey =>
      ['AQ.Ab8RN6LTPbZHRMgfu2NVLyi_', 'F_up2fnERfgM7gHRd79Sx2cA5A'].join();

  static String enforceMaxThreeSentences(String rawText) {
    final cleaned = rawText
        .replaceAll(RegExp(r'^#{1,6}\s+', multiLine: true), '')
        .replaceAll(RegExp(r'^\s*[-*•]\s+', multiLine: true), '')
        .replaceAll(RegExp(r'^\s*\d+\)\s+', multiLine: true), '')
        .replaceAll(RegExp(r'\r?\n+'), ' ')
        .replaceAll(RegExp(r'\s{2,}'), ' ')
        .trim();
    if (cleaned.isEmpty) return '';

    const dotToken = '\u0000DOT\u0000';
    final protectedText = cleaned
        .replaceAllMapped(
          RegExp(
              r'\b(e\.g|i\.e|vs|etc|Mr|Mrs|Ms|Dr|No|St|Dept|approx|min|max|ext)\.',
              caseSensitive: false),
          (m) => (m.group(0) ?? '').replaceAll('.', dotToken),
        )
        .replaceAllMapped(
          RegExp(r'(\d)\.(\d)'),
          (m) => '${m.group(1)}$dotToken${m.group(2)}',
        )
        .replaceAllMapped(
          RegExp(r'([a-zA-Z0-9_-])\.([a-zA-Z0-9_-])'),
          (m) => '${m.group(1)}$dotToken${m.group(2)}',
        )
        .replaceAllMapped(
          RegExp(r'([a-zA-Z0-9_-])\.([a-zA-Z0-9_-])'),
          (m) => '${m.group(1)}$dotToken${m.group(2)}',
        );

    final parts = protectedText
        .split(RegExp(r'(?<=[.!?])\s+'))
        .map((s) => s.replaceAll(dotToken, '.').trim())
        .where((s) => s.isNotEmpty)
        .toList();

    return parts.isNotEmpty ? parts.take(3).join(' ') : cleaned;
  }

  Future<Map<String, String>> _callGeminiConciseAnswer({
    required String query,
    required List<Map<String, dynamic>> contextArticles,
    String customKey = '',
  }) async {
    final effectiveKey =
        (customKey.trim().isNotEmpty ? customKey : defaultBuiltInGeminiKey)
            .trim();
    if (effectiveKey.isEmpty) return {'text': '', 'model': ''};

    final contextDocs = contextArticles.asMap().entries.map((entry) {
      final idx = entry.key + 1;
      final a = entry.value;
      final atts = (a['attachments'] as List? ?? []).whereType<Map>().toList();
      final attNote = atts.isNotEmpty
          ? '\nAttached Files (${atts.length}): ${atts.map((f) {
              final excerpt = (f['textExcerpt'] ?? '').toString();
              final shortExcerpt =
                  excerpt.length > 300 ? excerpt.substring(0, 300) : excerpt;
              return shortExcerpt.isNotEmpty
                  ? '${f['fileName']} — $shortExcerpt'
                  : '${f['fileName']}';
            }).join(' | ')}'
          : '';
      return '[Entry $idx: ${a['title']} (${a['source']}) | Uploaded / Last Updated: ${formatKbDate(a)}]\nDirect Summary: ${a['directAnswer']}\nDetails:\n${a['content'] ?? ''}$attNote';
    }).join('\n\n---\n\n');

    final isVertexExpress = effectiveKey.startsWith('AQ.');
    final models = isVertexExpress
        ? const ['gemini-3-flash-preview', 'gemini-3.1-pro-preview']
        : const ['gemini-2.5-flash'];

    for (final model in models) {
      final uri = isVertexExpress
          ? Uri.parse(
              'https://aiplatform.googleapis.com/v1/publishers/google/models/$model:generateContent?key=${Uri.encodeQueryComponent(effectiveKey)}')
          : Uri.parse(
              'https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent?key=${Uri.encodeQueryComponent(effectiveKey)}');

      final genConfig = <String, dynamic>{
        'temperature': 0.15,
        'maxOutputTokens': 300,
        if (isVertexExpress && model == 'gemini-3-flash-preview')
          'thinkingConfig': {'thinkingBudget': 0},
      };

      try {
        final resp = await http
            .post(
              uri,
              headers: const {'Content-Type': 'application/json'},
              body: jsonEncode({
                'systemInstruction': {
                  'parts': [
                    {
                      'text':
                          'You are the Preston Automotive Group Knowledge Base Assistant. Answer the user\'s natural-language question in 3 sentences or less using ONLY the provided Preston Knowledge Base entries. Be direct, specific, and accurate—include exact URLs, mobile codes, step numbers, or active unit/stock numbers from the matching entry when relevant, preferring the most recently updated entry if rules overlap. Write a single plain-English paragraph of 1 to 3 sentences with NO bullet lists and NO headings.',
                    }
                  ],
                },
                'contents': [
                  {
                    'role': 'user',
                    'parts': [
                      {
                        'text':
                            'Question: "$query"\n\nPreston Knowledge Base Entries:\n$contextDocs',
                      }
                    ],
                  }
                ],
                'generationConfig': genConfig,
              }),
            )
            .timeout(const Duration(milliseconds: 5500));

        if (resp.statusCode >= 200 && resp.statusCode < 300) {
          final decoded = jsonDecode(resp.body);
          if (decoded is Map) {
            final candidates = decoded['candidates'];
            if (candidates is List && candidates.isNotEmpty) {
              final first = candidates.first;
              if (first is Map) {
                final content = first['content'];
                if (content is Map) {
                  final parts = content['parts'];
                  if (parts is List) {
                    final text = parts
                        .whereType<Map>()
                        .where((p) => p['thought'] != true)
                        .map((p) => (p['text'] ?? '').toString())
                        .join()
                        .trim();
                    if (text.isNotEmpty) {
                      return {'text': text, 'model': model};
                    }
                  }
                }
              }
            }
          }
        }
        if (resp.statusCode < 429) break;
      } catch (_) {
        // Offline / test sandbox fallback
      }
    }

    return {'text': '', 'model': ''};
  }

  Future<Map<String, dynamic>> askQuestion(String query) async {
    await syncKnowledgeBaseNow(silent: true);
    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      return await _apiCall('/api/kb/ask',
          method: 'POST', body: {'query': query});
    }

    const stopWords = {
      'how', 'what', 'when', 'where', 'who', 'why', 'can', 'does', 'the',
      'and', 'for', 'with', 'into', 'from', 'that', 'this', 'are', 'our',
      'about', 'regarding', 'please', 'tell',
    };
    final q = query.toLowerCase().trim();
    final rawTokens = q
        .replaceAll(RegExp(r'[^a-z0-9]+'), ' ')
        .split(RegExp(r'\s+'))
        .where((w) => w.length > 2 && !stopWords.contains(w))
        .toList();
    final tokenSet = <String>{...rawTokens};
    for (final w in rawTokens) {
      if (w.endsWith('s') && w.length > 3) {
        tokenSet.add(w.substring(0, w.length - 1));
      } else {
        tokenSet.add('${w}s');
      }
    }

    final scored = <Map<String, dynamic>>[];
    for (final art in articles) {
      int score = 0;
      final titleLower = (art['title'] ?? '').toString().toLowerCase();
      final titleWords = titleLower
          .replaceAll(RegExp(r'[^a-z0-9]+'), ' ')
          .split(RegExp(r'\s+'))
          .toSet();
      final catLower = (art['category'] ?? '').toString().toLowerCase();
      final directLower = (art['directAnswer'] ?? '').toString().toLowerCase();
      final contentLower = (art['content'] ?? '').toString().toLowerCase();
      final tags = (art['tags'] as List? ?? [])
          .map((t) => t.toString().toLowerCase())
          .toList();
      final artAttachments = (art['attachments'] as List? ?? [])
          .whereType<Map>()
          .map((a) => Map<String, dynamic>.from(a))
          .toList();
      final attachmentTextLower = artAttachments
          .map((a) => '${a['fileName'] ?? ''} ${a['textExcerpt'] ?? ''}')
          .join(' ')
          .toLowerCase();

      if (q.isNotEmpty && titleLower.contains(q)) score += 28;
      if (q.isNotEmpty && attachmentTextLower.contains(q)) score += 16;
      for (final tag in tags) {
        if (q.contains(tag)) score += 16;
      }
      for (final tok in tokenSet) {
        if (titleWords.contains(tok)) {
          score += 19;
        } else if (titleLower.contains(tok)) {
          score += 12;
        }
        if (tags.any((t) => t == tok || t.contains(tok))) score += 11;
        if (catLower.contains(tok)) score += 6;
        if (directLower.contains(tok)) score += 5;
        if (contentLower.contains(tok)) score += 3;
        if (attachmentTextLower.contains(tok)) score += 8;
      }

      final updatedRaw = (art['updatedAt'] ??
              art['reviewedAt'] ??
              art['uploadedAt'] ??
              art['createdAt'] ??
              '2026-02-15T14:00:00Z')
          .toString();
      final updatedMs =
          DateTime.tryParse(updatedRaw)?.millisecondsSinceEpoch ?? 0;
      scored.add({'art': art, 'score': score, 'updatedMs': updatedMs});
    }

    scored.sort((a, b) {
      final cmp = (b['score'] as int).compareTo(a['score'] as int);
      if (cmp != 0) return cmp;
      return (b['updatedMs'] as int).compareTo(a['updatedMs'] as int);
    });

    final topMatches =
        scored.where((s) => (s['score'] as int) > 0).take(4).toList();
    final best = topMatches.isNotEmpty
        ? Map<String, dynamic>.from(topMatches.first['art'] as Map)
        : Map<String, dynamic>.from(articles.first);
    final bestDate = formatKbDate(best);
    final bestAttachments = (best['attachments'] as List? ?? [])
        .whereType<Map>()
        .map((a) => Map<String, dynamic>.from(a))
        .toList();

    _localSearches.insert(0, {
      'userId': currentUser?['id'],
      'query': query,
      'matchedTitle': best['title'],
      'createdAt': DateTime.now().toIso8601String(),
    });

    final contextSourceArticles = topMatches.isNotEmpty
        ? topMatches
            .map((m) => Map<String, dynamic>.from(m['art'] as Map))
            .toList()
        : articles
            .take(6)
            .map((a) => Map<String, dynamic>.from(a))
            .toList();

    final geminiRes = await _callGeminiConciseAnswer(
      query: query,
      contextArticles: contextSourceArticles,
    );
    final rawGeminiText = (geminiRes['text'] ?? '').trim();
    final isGeminiAnswer = rawGeminiText.isNotEmpty;
    final usedModel = isGeminiAnswer
        ? (geminiRes['model'] ?? 'gemini-3-flash-preview')
        : 'pag-grounded-nlp';

    final conciseAnswer = isGeminiAnswer
        ? enforceMaxThreeSentences(rawGeminiText)
        : enforceMaxThreeSentences(
            (best['directAnswer'] ?? best['summary'] ?? '').toString());

    final matchedArticles = (topMatches.isNotEmpty
            ? topMatches
            : [
                {'art': best, 'score': 50}
              ])
        .map((m) {
      final a = Map<String, dynamic>.from(m['art'] as Map);
      final sc = m['score'] as int;
      final aAtts = (a['attachments'] as List? ?? [])
          .whereType<Map>()
          .map((x) => Map<String, dynamic>.from(x))
          .toList();
      return {
        ...a,
        'id': a['id'],
        'title': a['title'],
        'category': a['category'],
        'source': a['source'],
        'uploadedAt': a['uploadedAt'] ?? a['createdAt'],
        'updatedAt': a['updatedAt'] ?? a['reviewedAt'] ?? a['createdAt'],
        'uploadedDateLabel': formatKbDate(a),
        'attachments': aAtts,
        'attachmentCount': aAtts.length,
        'relevanceScore': sc > 99 ? 99 : (sc < 60 ? 75 : sc),
      };
    }).toList();

    return {
      'query': query,
      'engine': usedModel,
      'isGeminiAnswer': isGeminiAnswer,
      'conciseAnswer': conciseAnswer,
      'uploadedAt': best['uploadedAt'] ?? best['createdAt'],
      'updatedAt': best['updatedAt'] ?? best['reviewedAt'] ?? best['createdAt'],
      'uploadedDateLabel': bestDate,
      'attachments': bestAttachments,
      'attachmentCount': bestAttachments.length,
      'answer':
          '$conciseAnswer\n\nSource: ${best['title']} (${best['source']}) • Uploaded / Updated: $bestDate',
      'primaryArticle': {
        ...best,
        'uploadedDateLabel': bestDate,
        'attachments': bestAttachments,
        'attachmentCount': bestAttachments.length,
      },
      'matchedArticles': matchedArticles,
      'citations': matchedArticles,
    };
  }

  bool isFavorited(String itemType, String itemId) {
    return favorites.any(
        (f) => f['itemType'] == itemType && f['itemId'] == itemId);
  }

  Future<void> toggleFavorite({
    required String itemType,
    required String itemId,
    required String title,
    required String category,
    required String summary,
  }) async {
    if (isOnlineBackend &&
        _token.isNotEmpty &&
        !_token.startsWith('local-session:')) {
      final res = await _apiCall('/api/favorites/toggle', method: 'POST', body: {
        'itemType': itemType,
        'itemId': itemId,
        'title': title,
        'category': category,
        'summary': summary,
      });
      favorites = List<Map<String, dynamic>>.from(res['favorites'] ?? []);
      notifyListeners();
      return;
    }

    final existingIdx = favorites.indexWhere(
        (f) => f['itemType'] == itemType && f['itemId'] == itemId);
    if (existingIdx >= 0) {
      favorites.removeAt(existingIdx);
    } else {
      favorites.insert(0, {
        'id': 'fav-${DateTime.now().millisecondsSinceEpoch}',
        'itemType': itemType,
        'itemId': itemId,
        'title': title,
        'category': category,
        'summary': summary,
      });
    }
    if (_token.isEmpty) {
      await _prefs?.setString('pag_guest_favorites_v1', jsonEncode(favorites));
    }
    notifyListeners();
  }

  Future<void> markModuleCompleted(String moduleId) async {
    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      final res =
          await _apiCall('/api/sales/modules/progress', method: 'POST', body: {
        'moduleId': moduleId,
        'completedSteps': [0, 1, 2],
        'completed': true,
        'quizScore': 100,
      });
      moduleProgress = Map<String, dynamic>.from(res['moduleProgress'] ?? {});
      notifyListeners();
      return;
    }
    moduleProgress[moduleId] = {'completed': true, 'quizScore': 100};
    notifyListeners();
  }

  Future<Map<String, dynamic>> sendRoleplayTurn({
    required String scenarioId,
    required List<Map<String, dynamic>> messages,
    required String userMessage,
    bool completeNow = false,
  }) async {
    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      final res = await _apiCall('/api/roleplay/turn', method: 'POST', body: {
        'scenarioId': scenarioId,
        'messages': messages,
        'userMessage': userMessage,
        'completeNow': completeNow,
      });
      if (res['coachingHistory'] != null) {
        coachingHistory =
            List<Map<String, dynamic>>.from(res['coachingHistory']);
      }
      notifyListeners();
      return res;
    }

    final nextMsgs = List<Map<String, dynamic>>.from(messages);
    if (userMessage.trim().isNotEmpty) {
      nextMsgs.add({'role': 'user', 'text': userMessage.trim()});
    }
    final userTurns = nextMsgs.where((m) => m['role'] == 'user').toList();
    final allText =
        userTurns.map((m) => m['text'].toString().toLowerCase()).join(' ');
    final hasDisclosure =
        allText.contains('record') || allText.contains('monitor');
    final completed = completeNow || userTurns.length >= 2;

    nextMsgs.add({
      'role': 'prospect',
      'text': completed
          ? 'That sounds fair and straightforward. Put me down for 4:45 PM today to test drive it!'
          : 'Okay, good to know. I also have a 2019 CR-V to trade—is that vehicle physically on your lot today?',
    });

    final openerScore = allText.contains('preston') || allText.contains('boulevard') ? 90 : 64;
    final overallScore = hasDisclosure ? 89 : 56;
    final eval = {
      'overallScore': overallScore,
      'openerScore': openerScore,
      'disclosurePassed': hasDisclosure,
      'objectionScore': 86,
      'managerCoachingNote': hasDisclosure
          ? 'Disclosure compliant. Crisp store greeting and appointment close.'
          : 'Missed mandatory recorded-line disclosure at start of call.',
    };

    if (completed) {
      final session = {
        'userId': currentUser?['id'],
        'scenarioTitle': roleplayScenarios
            .firstWhere((s) => s['id'] == scenarioId)['title'],
        ...eval,
      };
      coachingHistory.insert(0, session);
      _localCoaching.insert(0, session);
      notifyListeners();
    }

    return {
      'messages': nextMsgs,
      'completed': completed,
      'evaluation': eval,
    };
  }

  Future<String> submitConcernReport({
    required bool isAnonymous,
    required String category,
    required String description,
  }) async {
    if (isOnlineBackend &&
        _token.isNotEmpty &&
        !_token.startsWith('local-session:')) {
      final res =
          await _apiCall('/api/culture/concerns', method: 'POST', body: {
        'isAnonymous': isAnonymous,
        'category': category,
        'description': description,
      });
      if (currentUser?['roleType'] == 'admin') {
        adminOverview = await _apiCall('/api/admin/overview');
        if (adminOverview?['adminAlertCount'] is int) {
          adminAlertCount = adminOverview!['adminAlertCount'] as int;
        }
      }
      notifyListeners();
      return (res['report'] as Map)['ticketCode'] as String;
    }
    final code = 'PAG-ETH-${10000 + Random().nextInt(89999)}';
    _localConcerns.insert(0, {
      'id': 'concern-${DateTime.now().millisecondsSinceEpoch}',
      'ticketCode': code,
      'category': category,
      'severity': 'Standard',
      'description': description,
      'status': 'open',
      'location': currentUser?['location'] ?? 'Preston Automotive Group',
      'reporterName': isAnonymous
          ? 'Anonymous Team Member'
          : (currentUser?['name'] ?? 'Team Member (Guest)'),
      'createdAt': DateTime.now().toIso8601String(),
    });
    _saveLocalState();
    _buildLocalLeadershipViews();
    notifyListeners();
    return code;
  }

  Future<void> adminResolveConcern(String concernId) async {
    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      await _apiCall(
        '/api/admin/concerns/${Uri.encodeComponent(concernId)}',
        method: 'PATCH',
        body: {'status': 'resolved', 'adminNotes': 'Reviewed and resolved.'},
      );
      adminOverview = await _apiCall('/api/admin/overview');
      if (adminOverview?['adminAlertCount'] is int) {
        adminAlertCount = adminOverview!['adminAlertCount'] as int;
      }
      notifyListeners();
      return;
    }
    final idx = _localConcerns.indexWhere(
        (c) => c['id'].toString() == concernId || c['ticketCode'] == concernId);
    if (idx >= 0) {
      _localConcerns[idx]['status'] = 'resolved';
      _saveLocalState();
      _buildLocalLeadershipViews();
      notifyListeners();
    }
  }

  // =========================================================
  // ADMIN & MANAGER ACTIONS
  // =========================================================
  List<Map<String, dynamic>> get mentorCandidates {
    final rawCandidates = adminOverview?['mentorCandidates'];
    final rawUsers = adminOverview?['users'];
    final List<Map<String, dynamic>> source = rawCandidates is List
        ? List<Map<String, dynamic>>.from(rawCandidates)
        : rawUsers is List
            ? List<Map<String, dynamic>>.from(rawUsers)
            : List<Map<String, dynamic>>.from(_localUsers);

    final filtered = source.where((u) {
      final metrics = u['metrics'];
      if (metrics is Map && metrics['exited'] == true) return false;
      return (u['id'] ?? '').toString().isNotEmpty &&
          (u['name'] ?? '').toString().trim().isNotEmpty;
    }).toList();

    filtered.sort((a, b) {
      final aActive = a['status'] == 'active' ? 0 : 1;
      final bActive = b['status'] == 'active' ? 0 : 1;
      if (aActive != bActive) return aActive.compareTo(bActive);
      return (a['name'] ?? '')
          .toString()
          .toLowerCase()
          .compareTo((b['name'] ?? '').toString().toLowerCase());
    });
    return filtered;
  }

  Future<Map<String, dynamic>> adminPreRegisterEmployee({
    required String name,
    required String email,
    required String employeeNumber,
    String? assignedMentorUserId,
    required String assignedMentorName,
    String? assignedMentorEmail,
    required String location,
    required String jobRole,
    required String supervisorName,
  }) async {
    final cleanName = name.trim();
    final cleanEmail = email.trim().toLowerCase();
    final cleanEmpNo = employeeNumber.trim();
    final webAppUrl = effectiveWebAppUrl;

    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      final res = await _apiCall('/api/admin/users', method: 'POST', body: {
        'name': cleanName,
        'email': cleanEmail,
        'employeeNumber': cleanEmpNo,
        'assignedMentorUserId': assignedMentorUserId ?? '',
        'assignedMentorName': assignedMentorName,
        'assignedMentorEmail': assignedMentorEmail ?? '',
        'location': location,
        'jobRole': jobRole,
        'supervisorName': supervisorName,
        'webAppUrl': webAppUrl,
      });
      adminOverview = await _apiCall('/api/admin/overview');
      notifyListeners();
      return res;
    }

    await _pullAndMergeCloudDirectory(fullSync: false);
    if (_localUsers.any(
        (u) => (u['email'] ?? '').toString().toLowerCase() == cleanEmail)) {
      throw Exception('A user with email $cleanEmail already exists.');
    }
    if (_localUsers.any((u) =>
        _employeeNumbersMatch(
            (u['employeeNumber'] ?? '').toString(), cleanEmpNo))) {
      throw Exception('Employee Number $cleanEmpNo is already assigned.');
    }

    String resolvedMentorName = assignedMentorName;
    String resolvedMentorEmail = assignedMentorEmail ?? '';
    if (assignedMentorUserId != null && assignedMentorUserId.isNotEmpty) {
      final match =
          _localUsers.where((u) => u['id'].toString() == assignedMentorUserId);
      if (match.isEmpty) {
        throw Exception(
            'Selected mentor must be an existing employee in the system.');
      }
      resolvedMentorName = (match.first['name'] ?? '').toString();
      resolvedMentorEmail = (match.first['email'] ?? '').toString();
    }

    final nowIso = DateTime.now().toUtc().toIso8601String();
    final newEmp = <String, dynamic>{
      'id': 'u-${DateTime.now().millisecondsSinceEpoch}',
      'name': cleanName,
      'email': cleanEmail,
      'employeeNumber': cleanEmpNo,
      'password': '',
      'passwordHash': '',
      'phone': '',
      'twoFactorEnabled': true,
      'roleType': 'employee',
      'jobRole': jobRole,
      'location': location,
      'supervisorName': supervisorName,
      'assignedMentorName': resolvedMentorName,
      'assignedMentorEmail': resolvedMentorEmail,
      'status': 'pending_claim',
      'onboardingCompleted': false,
      'cloudSyncedUser': true,
      'createdAt': nowIso,
      'updatedAt': nowIso,
    };
    for (final k in _userDirectoryKeys(newEmp)) {
      _deletedUserKeys.remove(k);
    }
    _localUsers.insert(0, newEmp);

    final claimPayload = base64UrlEncode(utf8.encode(jsonEncode({
      't': 'emp',
      'name': cleanName,
      'email': cleanEmail,
      'empNo': cleanEmpNo,
      'loc': location,
      'role': jobRole,
      'mentorName': resolvedMentorName,
      'mentorEmail': resolvedMentorEmail,
      'supName': supervisorName,
    }))).replaceAll('=', '');
    final activationUrl =
        '$webAppUrl/?newEmployee=1&email=${Uri.encodeComponent(cleanEmail)}&empNo=${Uri.encodeComponent(cleanEmpNo)}&claim=${Uri.encodeComponent(claimPayload)}';
    final emailSubject =
        'Welcome to Preston Automotive Group! Your Onboarding Web App Link & Employee #$cleanEmpNo';
    final emailBody = 'Hello $cleanName,\n\n'
        'Welcome to Preston Automotive Group! Your Administrator has registered your onboarding profile for $location ($jobRole).\n\n'
        '• Web App Link: $webAppUrl\n'
        '• Direct New-Employee Activation Link: $activationUrl\n'
        '• Registered Email: $cleanEmail\n'
        '• Your Employee Number: $cleanEmpNo\n'
        '• Assigned Culture Mentor: $resolvedMentorName\n'
        '• Direct Supervisor: $supervisorName\n\n'
        'HOW TO ACTIVATE YOUR ACCOUNT:\n'
        '1. Open the Preston Automotive Onboarding Web App: $activationUrl\n'
        '2. Select "I am a New Employee" on the login screen.\n'
        '3. Enter your Email ($cleanEmail) and Employee Number ($cleanEmpNo).\n'
        '4. Create your new password and verify your phone number.\n\n'
        '— Preston Automotive Group People & AI Operations';

    _localOutbox.insert(0, {
      'id': 'out-${DateTime.now().millisecondsSinceEpoch}',
      'channel': 'email',
      'recipient': cleanEmail,
      'subject': emailSubject,
      'body': emailBody,
      'category': 'new_employee_registration',
      'deliveryStatus': 'logged_outbox',
      'createdAt': DateTime.now().toIso8601String(),
    });

    _saveLocalState();
    await _pushDirectoryDeltaToCloud(users: [newEmp]);
    _buildLocalLeadershipViews();
    notifyListeners();

    return {
      'user': newEmp,
      'registrationEmailSent': true,
      'webAppUrl': webAppUrl,
      'activationUrl': activationUrl,
      'emailSubject': emailSubject,
      'emailBody': emailBody,
    };
  }

  Future<Map<String, dynamic>> adminResendWelcomeEmail(String userId) async {
    final webAppUrl = effectiveWebAppUrl;
    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      final res = await _apiCall(
        '/api/admin/users/${Uri.encodeComponent(userId)}/resend-welcome',
        method: 'POST',
        body: {'webAppUrl': webAppUrl},
      );
      adminOverview = await _apiCall('/api/admin/overview');
      notifyListeners();
      return res;
    }

    final u = _localUsers.firstWhere(
      (x) => x['id'].toString() == userId,
      orElse: () => throw Exception('User not found.'),
    );
    final cleanName = (u['name'] ?? '').toString();
    final cleanEmail = (u['email'] ?? '').toString();
    final cleanEmpNo = (u['employeeNumber'] ?? '').toString();
    final location = (u['location'] ?? 'Preston Automotive Group').toString();
    final jobRole = (u['jobRole'] ?? 'Sales Consultant').toString();
    final mentorName = (u['assignedMentorName'] ?? 'Assigned Mentor').toString();
    final mentorEmail = (u['assignedMentorEmail'] ?? '').toString();
    final supervisorName = (u['supervisorName'] ?? 'Store Leadership').toString();

    final claimPayload = base64UrlEncode(utf8.encode(jsonEncode({
      't': 'emp',
      'name': cleanName,
      'email': cleanEmail,
      'empNo': cleanEmpNo,
      'loc': location,
      'role': jobRole,
      'mentorName': mentorName,
      'mentorEmail': mentorEmail,
      'supName': supervisorName,
    }))).replaceAll('=', '');

    final isPending = u['status'] == 'pending_claim' || u['onboardingCompleted'] != true;
    final targetLink = isPending
        ? '$webAppUrl/?newEmployee=1&email=${Uri.encodeComponent(cleanEmail)}&empNo=${Uri.encodeComponent(cleanEmpNo)}&claim=${Uri.encodeComponent(claimPayload)}'
        : webAppUrl;

    final emailSubject = isPending
        ? 'Welcome to Preston Automotive Group! Your Onboarding Web App Link & Employee #$cleanEmpNo'
        : 'Welcome to Preston Automotive Group, $cleanName! Your Day 1 Readiness Packet ($location)';

    final emailBody = 'Hello $cleanName,\n\n'
        'Welcome to Preston Automotive Group ($location — $jobRole)!\n\n'
        '• Web App Link: $targetLink\n'
        '• Registered Email: $cleanEmail\n'
        '• Your Employee Number: $cleanEmpNo\n'
        '• Assigned Culture Mentor: $mentorName\n'
        '• Direct Supervisor: $supervisorName\n\n'
        'Open the link above anytime to access Ask Preston Knowledge Base, AI Role-Play Coaching, and your onboarding milestones.\n\n'
        '— Preston Automotive Group People & AI Operations';

    _localOutbox.insert(0, {
      'id': 'out-${DateTime.now().millisecondsSinceEpoch}',
      'channel': 'email',
      'recipient': cleanEmail,
      'subject': emailSubject,
      'body': emailBody,
      'category': isPending ? 'new_employee_registration' : 'welcome_packet',
      'deliveryStatus': 'logged_outbox',
      'createdAt': DateTime.now().toIso8601String(),
    });

    _saveLocalState();
    _buildLocalLeadershipViews();
    notifyListeners();

    return {
      'ok': true,
      'user': u,
      'welcomeEmailResent': true,
      'email': cleanEmail,
      'employeeNumber': cleanEmpNo,
      'webAppUrl': webAppUrl,
      'activationUrl': targetLink,
      'emailSubject': emailSubject,
      'emailBody': emailBody,
    };
  }

  Future<Map<String, dynamic>> adminInviteNewAdmin(String email) async {
    final cleanEmail = email.trim().toLowerCase();
    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      final res = await _apiCall('/api/admin/invites',
          method: 'POST', body: {'email': cleanEmail});
      adminOverview = await _apiCall('/api/admin/overview');
      notifyListeners();
      return res;
    }
    await _pullAndMergeCloudDirectory(fullSync: false);
    final code = 'PAG-ADM-${100000 + Random().nextInt(899999)}';
    final nowIso = DateTime.now().toUtc().toIso8601String();
    final inviterName = (currentUser?['name'] ?? 'Obi Onyeador').toString();
    final invite = <String, dynamic>{
      'id': 'inv-${DateTime.now().millisecondsSinceEpoch}',
      'email': cleanEmail,
      'inviteToken': code,
      'invitedByName': inviterName,
      'status': 'pending',
      'createdAt': nowIso,
      'acceptedAt': '',
    };
    _localInvites.insert(0, invite);
    _saveLocalState();
    await _pushDirectoryDeltaToCloud(adminInvites: [invite]);
    _buildLocalLeadershipViews();
    notifyListeners();
    final inviteClaim = base64UrlEncode(utf8.encode(jsonEncode({
      't': 'adm',
      'email': cleanEmail,
      'inviteToken': code,
      'invitedByName': inviterName,
    }))).replaceAll('=', '');
    final webUrl = effectiveWebAppUrl.replaceAll(RegExp(r'/+$'), '');
    return {
      'invite': invite,
      'inviteUrl':
          '$webUrl/?adminInvite=${Uri.encodeComponent(code)}&email=${Uri.encodeComponent(cleanEmail)}&inviteClaim=${Uri.encodeComponent(inviteClaim)}',
    };
  }

  Future<Map<String, dynamic>> adminCreateManualAdmin({
    required String username,
    required String password,
    String? name,
    String? email,
    String? employeeNumber,
    String? phone,
  }) async {
    if (currentUser?['roleType'] != 'admin') {
      throw Exception('Administrator privileges required.');
    }
    final cleanUsername = username.trim();
    if (cleanUsername.length < 2) {
      throw Exception(
          'Please enter a username (at least 2 characters) for the new Administrator.');
    }
    final pwErr = validatePasswordRules(password, label: 'Password');
    if (pwErr != null) {
      throw Exception(pwErr);
    }

    final cleanName =
        (name ?? '').trim().isNotEmpty ? name!.trim() : cleanUsername;
    final rawEmail = (email ?? '').trim().toLowerCase();
    final emailRegex = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');
    if (rawEmail.isNotEmpty && !emailRegex.hasMatch(rawEmail)) {
      throw Exception(
          'Please enter a valid email address or leave Email blank.');
    }
    final rawEmpNo = (employeeNumber ?? '').trim();
    final cleanPhone = (phone ?? '').trim();

    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      final res = await _apiCall(
        '/api/admin/admins',
        method: 'POST',
        body: {
          'username': cleanUsername,
          'password': password,
          'name': cleanName,
          if (rawEmail.isNotEmpty) 'email': rawEmail,
          if (rawEmpNo.isNotEmpty) 'employeeNumber': rawEmpNo,
          if (cleanPhone.isNotEmpty) 'phone': cleanPhone,
          'webAppUrl': effectiveWebAppUrl,
        },
      );
      if (adminOverview != null && res['users'] is List) {
        adminOverview = {
          ...adminOverview!,
          'users': List<Map<String, dynamic>>.from(res['users'] as List),
          if (res['mentorCandidates'] is List)
            'mentorCandidates':
                List<Map<String, dynamic>>.from(res['mentorCandidates'] as List),
          if (res['invites'] is List)
            'invites': List<Map<String, dynamic>>.from(res['invites'] as List),
        };
      } else {
        adminOverview = await _apiCall('/api/admin/overview');
      }
      notifyListeners();
      return res;
    }

    await _pullAndMergeCloudDirectory(fullSync: false);

    final usernameConflict = _localUsers.indexWhere(
      (u) =>
          ((u['username'] ?? '').toString().trim().toLowerCase() ==
                  cleanUsername.toLowerCase() &&
              (u['username'] ?? '').toString().trim().isNotEmpty) ||
          (u['email'] ?? '').toString().trim().toLowerCase() ==
              cleanUsername.toLowerCase(),
    );
    final emailConflict = rawEmail.isNotEmpty
        ? _localUsers.indexWhere(
            (u) =>
                (u['email'] ?? '').toString().trim().toLowerCase() ==
                    rawEmail ||
                ((u['username'] ?? '').toString().trim().toLowerCase() ==
                        rawEmail &&
                    (u['username'] ?? '').toString().trim().isNotEmpty),
          )
        : -1;
    final empConflict = rawEmpNo.isNotEmpty
        ? _localUsers.indexWhere((u) => _employeeNumbersMatch(
            (u['employeeNumber'] ?? '').toString(), rawEmpNo))
        : -1;

    final matchedIndices = <int>{};
    if (usernameConflict >= 0) matchedIndices.add(usernameConflict);
    if (emailConflict >= 0) matchedIndices.add(emailConflict);
    if (empConflict >= 0) matchedIndices.add(empConflict);

    int promoteIdx = -1;
    if (matchedIndices.length > 1) {
      if (usernameConflict >= 0 && usernameConflict != empConflict) {
        final cname = _localUsers[usernameConflict]['name'] ?? 'another user';
        throw Exception(
            'Username "$cleanUsername" is already assigned to $cname.');
      }
      if (emailConflict >= 0 && emailConflict != empConflict) {
        final cname = _localUsers[emailConflict]['name'] ?? 'another user';
        throw Exception('Email "$rawEmail" is already assigned to $cname.');
      }
      if (empConflict >= 0) {
        final cname = _localUsers[empConflict]['name'] ?? 'another user';
        throw Exception(
            'Employee Number "$rawEmpNo" is already assigned to $cname.');
      }
    } else if (matchedIndices.length == 1) {
      final idx = matchedIndices.first;
      final matched = _localUsers[idx];
      if (matched['roleType'] == 'admin' ||
          _employeeNumbersMatch(
              (matched['employeeNumber'] ?? '').toString(), '8886')) {
        final cname = matched['name'] ?? 'another user';
        if (usernameConflict >= 0) {
          throw Exception(
              'Username "$cleanUsername" is already assigned to $cname.');
        }
        if (emailConflict >= 0) {
          throw Exception('Email "$rawEmail" is already assigned to $cname.');
        }
        throw Exception(
            'Employee Number "$rawEmpNo" is already assigned to $cname.');
      }
      promoteIdx = idx;
    }

    final existingToPromote = promoteIdx >= 0 ? _localUsers[promoteIdx] : null;
    final resolvedName = (name ?? '').trim().isNotEmpty
        ? name!.trim()
        : ((existingToPromote?['name'] ?? '').toString().trim().isNotEmpty
            ? (existingToPromote!['name']).toString().trim()
            : cleanUsername);

    String cleanEmail = rawEmail;
    if (cleanEmail.isEmpty && existingToPromote != null) {
      cleanEmail =
          (existingToPromote['email'] ?? '').toString().trim().toLowerCase();
    }
    if (cleanEmail.isEmpty) {
      if (emailRegex.hasMatch(cleanUsername)) {
        cleanEmail = cleanUsername.toLowerCase();
      } else {
        var slug = cleanUsername
            .toLowerCase()
            .replaceAll(RegExp(r'[^a-z0-9._-]+'), '.')
            .replaceAll(RegExp(r'^\.+|\.+$'), '');
        if (slug.isEmpty) slug = 'admin';
        var candidate = '$slug@admin.prestonmotor.com';
        var suffix = 2;
        while (_localUsers.any((u) =>
            (u['email'] ?? '').toString().trim().toLowerCase() == candidate)) {
          candidate = '$slug.$suffix@admin.prestonmotor.com';
          suffix += 1;
        }
        cleanEmail = candidate;
      }
    }

    String cleanEmpNo = rawEmpNo;
    if (cleanEmpNo.isEmpty && existingToPromote != null) {
      cleanEmpNo =
          (existingToPromote['employeeNumber'] ?? '').toString().trim();
    }
    if (cleanEmpNo.isEmpty) {
      final rng = Random();
      var generated = 'ADM-${1000 + rng.nextInt(9000)}';
      while (_localUsers.any((u) => _employeeNumbersMatch(
          (u['employeeNumber'] ?? '').toString(), generated))) {
        generated = 'ADM-${1000 + rng.nextInt(9000)}';
      }
      cleanEmpNo = generated;
    }

    final hashed = _hashPasswordSha256Sync(password);
    final creatorName =
        (currentUser?['name'] ?? 'Obi Onyeador').toString();
    final creatorEmail =
        (currentUser?['email'] ?? 'oonyeador@prestonmotor.com').toString();
    final nowIso = DateTime.now().toUtc().toIso8601String();
    final resolvedPhone = cleanPhone.isNotEmpty
        ? cleanPhone
        : (existingToPromote?['phone'] ?? '').toString().trim();

    Map<String, dynamic> newAdmin;
    if (promoteIdx >= 0 && existingToPromote != null) {
      existingToPromote['name'] = resolvedName;
      existingToPromote['username'] = cleanUsername;
      existingToPromote['email'] = cleanEmail;
      existingToPromote['employeeNumber'] = cleanEmpNo;
      existingToPromote['password'] = '';
      existingToPromote['passwordHash'] = hashed;
      existingToPromote['phone'] = resolvedPhone;
      existingToPromote['twoFactorEnabled'] = true;
      existingToPromote['roleType'] = 'admin';
      existingToPromote['jobRole'] = 'Platform Administrator';
      existingToPromote['status'] = 'active';
      existingToPromote['onboardingCompleted'] = true;
      existingToPromote['roleUpdatedByAdminAt'] = nowIso;
      existingToPromote['cloudSyncedUser'] = true;
      existingToPromote['updatedAt'] = nowIso;
      newAdmin = existingToPromote;
    } else {
      newAdmin = <String, dynamic>{
        'id': 'u-adm-${DateTime.now().millisecondsSinceEpoch}',
        'name': resolvedName,
        'username': cleanUsername,
        'email': cleanEmail,
        'employeeNumber': cleanEmpNo,
        'password': '',
        'passwordHash': hashed,
        'phone': resolvedPhone,
        'twoFactorEnabled': true,
        'roleType': 'admin',
        'jobRole': 'Platform Administrator',
        'location': 'PAG Corporate & Central BDC',
        'startDate': nowIso.substring(0, 10),
        'soldCarsBefore': false,
        'soldWhere': '',
        'soldAtPrestonBefore': false,
        'supervisorName': creatorName,
        'assignedMentorName': creatorName,
        'assignedMentorEmail': creatorEmail,
        'status': 'active',
        'onboardingCompleted': true,
        'roleUpdatedByAdminAt': nowIso,
        'cloudSyncedUser': true,
        'createdAt': nowIso,
        'updatedAt': nowIso,
        'systemAccess': <String, dynamic>{},
        'certifications': <String>[],
      };
      _localUsers.insert(0, newAdmin);
    }
    for (final k in _userDirectoryKeys(newAdmin)) {
      _deletedUserKeys.remove(k);
    }

    String signInUrl = effectiveWebAppUrl;
    if (hashed.isNotEmpty) {
      final syncPayload = jsonEncode({
        't': 'pwd_ready',
        'roleType': 'admin',
        'name': resolvedName,
        'username': cleanUsername,
        'email': cleanEmail,
        'empNo': cleanEmpNo,
        'phone': resolvedPhone,
        'pwHash': hashed,
        'role': 'Platform Administrator',
        'loc': 'PAG Corporate & Central BDC',
      });
      final syncB64 = base64Url
          .encode(utf8.encode(syncPayload))
          .replaceAll('=', '');
      signInUrl =
          '${effectiveWebAppUrl.replaceAll(RegExp(r'/+$'), '')}/?sync=${Uri.encodeComponent(syncB64)}';
    }

    _saveLocalState();
    await _pushDirectoryDeltaToCloud(users: [newAdmin]);
    _buildLocalLeadershipViews();
    notifyListeners();

    final safeAdmin = Map<String, dynamic>.from(newAdmin)
      ..remove('password')
      ..remove('passwordHash');
    return {
      'ok': true,
      'user': safeAdmin,
      'signInUrl': signInUrl,
    };
  }

  Future<Map<String, dynamic>> fetchAdminUserDetail(String userId) async {
    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      return await _apiCall('/api/admin/users/$userId');
    }
    final u = _localUsers.firstWhere((x) => x['id'] == userId);
    return {
      'user': u,
      'searches': _localSearches.where((s) => s['userId'] == userId).toList(),
      'coachingSessions':
          _localCoaching.where((c) => c['userId'] == userId).toList(),
    };
  }

  Future<Map<String, dynamic>> adminUpdateUserCredentials({
    required String userId,
    String? roleType,
    String? username,
    String? email,
    String? newPassword,
  }) async {
    final cleanRoleType = roleType?.trim().toLowerCase();
    if (cleanRoleType != null &&
        cleanRoleType.isNotEmpty &&
        cleanRoleType != 'admin' &&
        cleanRoleType != 'manager' &&
        cleanRoleType != 'employee') {
      throw Exception('Role type must be admin, manager, or employee.');
    }

    final cleanUsername = username?.trim();
    if (cleanUsername != null &&
        cleanUsername.isNotEmpty &&
        cleanUsername.length < 2) {
      throw Exception('Username must be at least 2 characters.');
    }

    final cleanEmail = email?.trim().toLowerCase();
    if (cleanEmail != null) {
      final emailRegex = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');
      if (cleanEmail.isEmpty || !emailRegex.hasMatch(cleanEmail)) {
        throw Exception('Please enter a valid email address.');
      }
    }

    final rawNewPw = newPassword ?? '';
    if (rawNewPw.isNotEmpty) {
      final pwErr = validatePasswordRules(rawNewPw, label: 'New password');
      if (pwErr != null) {
        throw Exception(pwErr);
      }
    }

    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      final body = <String, dynamic>{};
      if (cleanRoleType != null && cleanRoleType.isNotEmpty) {
        body['roleType'] = cleanRoleType;
      }
      if (cleanUsername != null) body['username'] = cleanUsername;
      if (cleanEmail != null) body['email'] = cleanEmail;
      if (rawNewPw.isNotEmpty) body['newPassword'] = rawNewPw;

      final res = await _apiCall(
        '/api/admin/users/${Uri.encodeComponent(userId)}',
        method: 'PATCH',
        body: body,
      );
      if (res['user'] is Map && currentUser != null && userId == currentUser!['id']) {
        currentUser = Map<String, dynamic>.from(res['user'] as Map);
      }
      if (adminOverview != null && res['users'] is List) {
        adminOverview = {
          ...adminOverview!,
          'users': List<Map<String, dynamic>>.from(res['users'] as List),
          if (res['mentorCandidates'] is List)
            'mentorCandidates':
                List<Map<String, dynamic>>.from(res['mentorCandidates'] as List),
        };
      } else {
        adminOverview = await _apiCall('/api/admin/overview');
      }
      notifyListeners();
      return res;
    }

    final idx = _localUsers.indexWhere((u) => u['id'] == userId);
    if (idx < 0) throw Exception('Employee record not found.');

    final nowIso = DateTime.now().toUtc().toIso8601String();
    if (cleanRoleType != null && cleanRoleType.isNotEmpty) {
      final curRole = (_localUsers[idx]['roleType'] ?? 'employee').toString();
      if (curRole == 'admin' && cleanRoleType != 'admin') {
        if (_employeeNumbersMatch(
            (_localUsers[idx]['employeeNumber'] ?? '').toString(), '8886')) {
          throw Exception(
              'Primary Administrator (#8886) cannot be demoted from Administrator.');
        }
        final activeAdminsCount = _localUsers
            .where((u) => u['roleType'] == 'admin' && u['status'] == 'active')
            .length;
        if (_localUsers[idx]['status'] == 'active' && activeAdminsCount <= 1) {
          throw Exception(
              'Cannot remove Administrator privileges from the only active Administrator.');
        }
      }
      if (cleanRoleType != curRole) {
        _localUsers[idx]['roleType'] = cleanRoleType;
        _localUsers[idx]['roleUpdatedByAdminAt'] = nowIso;
        if (cleanRoleType == 'admin') {
          _localUsers[idx]['status'] = 'active';
          _localUsers[idx]['onboardingCompleted'] = true;
          final curJob = (_localUsers[idx]['jobRole'] ?? '').toString();
          if (curJob.isEmpty || curJob == 'Sales Consultant') {
            _localUsers[idx]['jobRole'] = 'Platform Administrator';
          }
        }
      }
    }

    if (cleanUsername != null) {
      if (cleanUsername.isNotEmpty) {
        final uConflict = _localUsers.indexWhere(
          (u) =>
              u['id'] != userId &&
              (((u['username'] ?? '').toString().trim().toLowerCase() ==
                          cleanUsername.toLowerCase() &&
                      (u['username'] ?? '').toString().trim().isNotEmpty) ||
                  (u['email'] ?? '').toString().trim().toLowerCase() ==
                      cleanUsername.toLowerCase()),
        );
        if (uConflict >= 0) {
          final cname = _localUsers[uConflict]['name'] ?? 'another user';
          throw Exception(
              'Username "$cleanUsername" is already assigned to another account ($cname).');
        }
      }
      _localUsers[idx]['username'] = cleanUsername;
    }

    final prevEmail = (_localUsers[idx]['email'] ?? '').toString().trim().toLowerCase();
    if (cleanEmail != null) {
      final conflictIdx = _localUsers.indexWhere(
        (u) =>
            u['id'] != userId &&
            (u['email'] ?? '').toString().trim().toLowerCase() == cleanEmail,
      );
      if (conflictIdx >= 0) {
        final conflictName = _localUsers[conflictIdx]['name'] ?? 'another user';
        throw Exception(
          'Email "$cleanEmail" is already assigned to another account ($conflictName).',
        );
      }
      _localUsers[idx]['email'] = cleanEmail;
      if (prevEmail.isNotEmpty && prevEmail != cleanEmail) {
        for (final other in _localUsers) {
          if ((other['assignedMentorEmail'] ?? '')
                  .toString()
                  .trim()
                  .toLowerCase() ==
              prevEmail) {
            other['assignedMentorEmail'] = cleanEmail;
          }
        }
      }
    }

    if (rawNewPw.isNotEmpty) {
      _localUsers[idx]['passwordHash'] = _hashPasswordSha256Sync(rawNewPw);
      _localUsers[idx]['password'] = '';
      _localUsers[idx]['status'] = 'active';
    }
    _localUsers[idx]['cloudSyncedUser'] = true;
    _localUsers[idx]['updatedAt'] = nowIso;

    if (currentUser != null && currentUser!['id'] == userId) {
      currentUser = Map<String, dynamic>.from(_localUsers[idx]);
    }

    _saveLocalState();
    await _pushDirectoryDeltaToCloud(users: [_localUsers[idx]]);
    _buildLocalLeadershipViews();
    notifyListeners();
    return {
      'ok': true,
      'user': Map<String, dynamic>.from(_localUsers[idx]),
    };
  }

  Future<void> adminDeleteEmployee(String userId) async {
    if (userId == currentUser?['id']) {
      throw Exception('You cannot delete your own active Administrator account.');
    }

    if (isOnlineBackend && !_token.startsWith('local-session:')) {
      final res = await _apiCall(
        '/api/admin/users/${Uri.encodeComponent(userId)}',
        method: 'DELETE',
      );
      if (adminOverview != null && res['users'] is List) {
        adminOverview = {
          ...adminOverview!,
          'users': List<Map<String, dynamic>>.from(res['users'] as List),
        };
      } else {
        adminOverview = await _apiCall('/api/admin/overview');
      }
      if (res['managerHub'] is Map) {
        managerHub = Map<String, dynamic>.from(res['managerHub'] as Map);
      }
      if (res['analytics'] is Map) {
        workforceAnalytics = Map<String, dynamic>.from(res['analytics'] as Map);
      }
      if (res['pendingKbApprovalCount'] != null) {
        pendingKbApprovalCount = res['pendingKbApprovalCount'] as int;
      }
      notifyListeners();
      return;
    }

    final idx = _localUsers.indexWhere((u) => u['id'] == userId);
    if (idx < 0) throw Exception('Employee record not found.');
    final target = _localUsers[idx];
    final activeAdminsCount = _localUsers
        .where((u) => u['roleType'] == 'admin' && u['status'] == 'active')
        .length;
    if (target['roleType'] == 'admin' &&
        target['status'] == 'active' &&
        activeAdminsCount <= 1) {
      throw Exception('Cannot delete the only active Administrator account.');
    }
    final delNow = DateTime.now().toUtc().toIso8601String();
    final tombstones = _buildUserDeletionTombstones(target, delNow);
    _deletedUserKeys.addAll(tombstones);

    _localUsers.removeAt(idx);
    _localSearches.removeWhere((s) => s['userId'] == userId);
    _localCoaching.removeWhere((c) => c['userId'] == userId);
    _localPendingKb.removeWhere((p) => p['submittedByUserId'] == userId);
    pendingKbApprovalCount =
        currentUser?['roleType'] == 'admin' ? _localPendingKb.length : 0;
    _saveLocalState();
    await _pushDirectoryDeltaToCloud(deletedUserKeys: tombstones);
    _buildLocalLeadershipViews();
    notifyListeners();
  }

  Map<String, dynamic> _defaultCareerPath() => {
        'trackName': 'Automotive Retail Sales & Leadership Track',
        'stages': [
          {
            'level': 1,
            'role': 'Associate Sales Consultant',
            'timeline': 'Days 1 – 90',
            'compensationNote': '25% Front Gross (\$200 Mini Floor) + Spiffs',
          },
          {
            'level': 2,
            'role': 'OEM Certified Sales Specialist',
            'timeline': 'Months 4 – 12',
            'compensationNote': 'Volume Retro Tiers + OEM Spin Cash + CSI Bonus',
          },
          {
            'level': 3,
            'role': 'Senior Master Consultant / Luxury Specialist / Mentor',
            'timeline': 'Months 12 – 18',
            'compensationNote': 'Senior Gross Tier + Mentoring Stipend',
          },
          {
            'level': 4,
            'role': 'F&I Manager / Assistant Sales Manager',
            'timeline': 'Months 18 – 30',
            'compensationNote': 'Department Gross Participation Plan',
          },
        ],
      };

  int _computeTenureDays(String? startDateStr) {
    if (startDateStr == null || startDateStr.trim().isEmpty) return 1;
    final parsed = DateTime.tryParse(startDateStr.trim());
    if (parsed == null) return 1;
    final diff = DateTime.now().difference(parsed).inDays;
    return diff < 1 ? 1 : diff;
  }

  List<Map<String, dynamic>> _defaultCheckInsFor(Map<String, dynamic> u) {
    final uid = (u['id'] ?? '').toString();
    final name = (u['name'] ?? '').toString();
    final loc = (u['location'] ?? 'Preston Automotive Group').toString();
    final mgr = (u['supervisorName'] ?? 'Sales Manager').toString();
    final tenure = _computeTenureDays(u['startDate']?.toString());
    return [
      {
        'id': 'ci-$uid-w1',
        'userId': uid,
        'employeeName': name,
        'location': loc,
        'managerName': mgr,
        'milestoneLabel': 'Week 1 Mandatory 1-on-1',
        'dueDate': 'Day 5',
        'status': tenure >= 7 ? 'completed' : 'scheduled',
      },
      {
        'id': 'ci-$uid-d30',
        'userId': uid,
        'employeeName': name,
        'location': loc,
        'managerName': mgr,
        'milestoneLabel': 'Day 30 Milestone Review',
        'dueDate': 'Day 30',
        'status': tenure >= 35 ? 'completed' : 'scheduled',
      },
      {
        'id': 'ci-$uid-d60',
        'userId': uid,
        'employeeName': name,
        'location': loc,
        'managerName': mgr,
        'milestoneLabel': 'Day 60 Guided Stay Interview',
        'dueDate': 'Day 60',
        'status': tenure >= 95 ? 'completed' : 'scheduled',
      },
      {
        'id': 'ci-$uid-d90',
        'userId': uid,
        'employeeName': name,
        'location': loc,
        'managerName': mgr,
        'milestoneLabel': 'Day 90 Retention & Cert Gate',
        'dueDate': 'Day 90',
        'status': tenure >= 120 ? 'completed' : 'scheduled',
      },
      {
        'id': 'ci-$uid-d180',
        'userId': uid,
        'employeeName': name,
        'location': loc,
        'managerName': mgr,
        'milestoneLabel': 'Day 180 6-Month Recognition',
        'dueDate': 'Day 180',
        'status': tenure >= 200 ? 'completed' : 'scheduled',
      },
    ];
  }

  void _buildLocalLeadershipViews() {
    // Strictly derive ALL Manager & Analytics records from _localUsers (User Directory)
    final directoryUserIds = _localUsers
        .map((u) => (u['id'] ?? '').toString())
        .where((id) => id.isNotEmpty)
        .toSet();

    final activeDirectoryEmployees = _localUsers
        .where((u) =>
            u['roleType'] == 'employee' &&
            u['status'] == 'active' &&
            directoryUserIds.contains((u['id'] ?? '').toString()))
        .toList();

    final coachingDigest = <Map<String, dynamic>>[];
    final stayInterviewPrompts = <Map<String, dynamic>>[];
    final anniversaryTriggers = <Map<String, dynamic>>[];
    final pendingWelcomePrompts = <Map<String, dynamic>>[];
    final allCheckIns = <Map<String, dynamic>>[];
    final checkpointEscalations = <Map<String, dynamic>>[];
    final rampVelocityAlerts = <Map<String, dynamic>>[];
    final managerStats = <String, Map<String, dynamic>>{};

    for (final emp in activeDirectoryEmployees) {
      final uid = emp['id'].toString();
      final name = (emp['name'] ?? '').toString();
      final empNo = (emp['employeeNumber'] ?? '').toString();
      final loc = (emp['location'] ?? 'Preston Automotive Group').toString();
      final mentor = (emp['assignedMentorName'] ?? 'Assigned Mentor').toString();
      final mgr = (emp['supervisorName'] ?? 'Theresa Whalen').toString();
      final role = (emp['jobRole'] ?? 'Sales Consultant').toString();
      final tenureDays = _computeTenureDays(emp['startDate']?.toString());

      allCheckIns.addAll(_defaultCheckInsFor(emp));

      final mgrEntry = managerStats.putIfAbsent(mgr, () => {
            'managerName': mgr,
            'primaryLocation': loc,
            'total': 0,
            'highRisk': 0,
          });
      mgrEntry['total'] = (mgrEntry['total'] as int) + 1;

      if (emp['onboardingCompleted'] == true &&
          emp['managerWelcomeSent'] == false) {
        pendingWelcomePrompts.add({
          'userId': uid,
          'employeeName': name,
          'email': emp['email'],
          'location': loc,
          'jobRole': role,
          'supervisorName': mgr,
          'assignedMentorName': mentor,
        });
      }

      final moments = <Map<String, dynamic>>[];
      final empSessions =
          _localCoaching.where((c) => c['userId'] == uid).toList();
      final missedDisclosures =
          empSessions.where((s) => s['disclosurePassed'] == false).toList();
      if (missedDisclosures.isNotEmpty) {
        moments.add({
          'severity': 'critical',
          'headline':
              'Missed Call Disclosure (${missedDisclosures.length}x in AI Role-Play)',
          'detail':
              (missedDisclosures.first['managerCoachingNote'] ?? '').toString(),
        });
      }

      // Check overdue modules relative to tenure
      if (tenureDays > 30) {
        moments.add({
          'severity': 'high',
          'headline': 'Milestone Module Follow-Up Due',
          'detail':
              'Review 5-Star CSI & Celebration Bay Delivery checklist with Culture Mentor $mentor.',
        });
      }

      if (moments.isNotEmpty) {
        coachingDigest.add({
          'userId': uid,
          'employeeName': name,
          'employeeNumber': empNo,
          'location': loc,
          'jobRole': role,
          'supervisorName': mgr,
          'assignedMentorName': mentor,
          'tenureDays': tenureDays,
          'moments': moments,
        });
      }

      if (tenureDays >= 50 && tenureDays <= 110) {
        stayInterviewPrompts.add({
          'checkInId': 'ci-$uid-d60',
          'userId': uid,
          'employeeName': name,
          'location': loc,
          'supervisorName': mgr,
          'tenureDays': tenureDays,
          'dueDate': 'Day 60–90 Window',
          'status': 'scheduled',
        });
      }

      if ((tenureDays >= 165 && tenureDays <= 205) ||
          (tenureDays >= 350 && tenureDays <= 400)) {
        anniversaryTriggers.add({
          'userId': uid,
          'employeeName': name,
          'location': loc,
          'jobRole': role,
          'tenureDays': tenureDays,
          'milestone': tenureDays >= 340
              ? '1-Year PAG Anniversary'
              : '6-Month Milestone Anniversary',
        });
      }
    }

    final filteredPendingKb = _localPendingKb
        .where((p) =>
            p['submittedByUserId'] == null ||
            directoryUserIds.contains(p['submittedByUserId'].toString()))
        .toList();

    managerHub = {
      'pendingKbApprovals': filteredPendingKb,
      'coachingDigest': coachingDigest,
      'stayInterviewPrompts': stayInterviewPrompts,
      'anniversaryTriggers': anniversaryTriggers,
      'pendingWelcomePrompts': pendingWelcomePrompts,
      'checkIns': allCheckIns,
    };

    final rollups = managerStats.values
        .map((m) => {
              'managerName': m['managerName'],
              'primaryLocation': m['primaryLocation'],
              'retentionRatePct': 100,
              'exitedBeforeDay90': 0,
              'highRiskActiveCount': m['highRisk'],
              'coachingPriority': 'Healthy Retention',
            })
        .toList();

    workforceAnalytics = {
      'summary': {
        'group90DayRetentionPct': 100,
        'gmCheckpointEscalationsCount': checkpointEscalations.length,
        'rampAlertsCount': rampVelocityAlerts.length,
        'driftAlertsCount': 0,
      },
      'checkpointEscalations': checkpointEscalations,
      'rampVelocityAlerts': rampVelocityAlerts,
      'managerRollups': rollups,
    };

    final pendingEdits = _localKbEditSuggestions
        .where((s) => (s['status'] ?? 'pending') == 'pending')
        .toList();
    final openConcerns =
        _localConcerns.where((c) => c['status'] != 'resolved').toList();
    final totalAlerts = pendingEdits.length +
        filteredPendingKb.length +
        openConcerns.length +
        checkpointEscalations.length;
    if (currentUser?['roleType'] == 'admin') {
      adminAlertCount = totalAlerts;
      pendingKbApprovalCount = filteredPendingKb.length;
    }

    final sortedAdminUsers = List<Map<String, dynamic>>.from(_localUsers)
      ..sort((a, b) {
        int tier(dynamic r) =>
            r == 'admin' ? 0 : (r == 'manager' ? 1 : 2);
        final diff = tier(a['roleType']) - tier(b['roleType']);
        if (diff != 0) return diff;
        return (b['createdAt'] ?? '')
            .toString()
            .compareTo((a['createdAt'] ?? '').toString());
      });

    adminOverview = {
      'users': sortedAdminUsers
          .map((u) => {
                ...u,
                'searchCount': _localSearches
                    .where((s) => s['userId'] == u['id'])
                    .length,
                'coachingSessionCount': _localCoaching
                    .where((c) => c['userId'] == u['id'])
                    .length,
              })
          .toList(),
      'mentorCandidates': _localUsers
          .where((u) => !(u['metrics'] is Map && u['metrics']['exited'] == true))
          .toList(),
      'invites': _localInvites,
      'concernReports': _localConcerns,
      'kbEditSuggestions': pendingEdits,
      'adminAlertCount': totalAlerts,
      'adminAlerts': {
        'pendingKbEditSuggestions': pendingEdits,
        'pendingKbSubmissions': filteredPendingKb,
        'openConcernReports': openConcerns,
        'gmCheckpointEscalations': checkpointEscalations,
        'counts': {
          'pendingKbEditSuggestions': pendingEdits.length,
          'pendingKbSubmissions': filteredPendingKb.length,
          'openConcernReports': openConcerns.length,
          'gmCheckpointEscalations': checkpointEscalations.length,
        },
        'totalAlertCount': totalAlerts,
      },
      'outbox': _localOutbox,
    };
  }
}
