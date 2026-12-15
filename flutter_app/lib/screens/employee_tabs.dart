import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import '../services/onboarding_service.dart';

// =========================================================
// TAB 1: ASK PRESTON NATURAL-LANGUAGE KNOWLEDGE BASE
// =========================================================
class AskPrestonTab extends StatefulWidget {
  const AskPrestonTab({super.key});

  @override
  State<AskPrestonTab> createState() => _AskPrestonTabState();
}

class _AskPrestonTabState extends State<AskPrestonTab> {
  final _svc = OnboardingService.instance;
  final _askCtrl = TextEditingController();
  bool _asking = false;
  Map<String, dynamic>? _qaResult;

  bool _showAddForm = false;
  bool _submittingKb = false;
  final _kbTitleCtrl = TextEditingController();
  final _kbTagsCtrl = TextEditingController();
  final _kbDirectCtrl = TextEditingController();
  final _kbContentCtrl = TextEditingController();
  final _kbGuestNameCtrl = TextEditingController();
  final Set<String> _selectedKbCategories = {'CRM & Systems'};
  final List<Map<String, dynamic>> _stagedKbFiles = [];

  static const List<String> _kbCategories = [
    'CRM & Systems',
    'Sales Process',
    'Compliance & Disclosures',
    'Handbook & Culture',
    'Product & Lot Operations',
    'Sales Consultants',
  ];

  @override
  void initState() {
    super.initState();
    _svc.syncKnowledgeBaseNow(silent: true);
  }

  static List<Map<String, dynamic>> extractAttachments(
      Map<String, dynamic>? item) {
    if (item == null) return [];
    final raw = item['attachments'] ??
        (item['primaryArticle'] is Map
            ? (item['primaryArticle'] as Map)['attachments']
            : null);
    if (raw is! List) return [];
    return raw
        .whereType<Map>()
        .map((a) => Map<String, dynamic>.from(a))
        .toList();
  }

  static IconData iconForMime(String mime, String fileName) {
    final m = mime.toLowerCase();
    final f = fileName.toLowerCase();
    if (m.startsWith('image/') ||
        f.endsWith('.png') ||
        f.endsWith('.jpg') ||
        f.endsWith('.jpeg') ||
        f.endsWith('.webp')) {
      return Icons.image_outlined;
    }
    if (m.contains('pdf') || f.endsWith('.pdf')) {
      return Icons.picture_as_pdf_outlined;
    }
    if (m.contains('sheet') ||
        m.contains('excel') ||
        m.contains('csv') ||
        f.endsWith('.csv') ||
        f.endsWith('.xlsx') ||
        f.endsWith('.xls')) {
      return Icons.table_chart_outlined;
    }
    return Icons.description_outlined;
  }

  Future<List<Map<String, dynamic>>> _pickOrComposeFiles(
      BuildContext context) async {
    try {
      return await _svc.pickFilesFromDevice();
    } on MissingPluginException {
      if (!context.mounted) return [];
      final created = await _showQuickTextAttachmentFallbackDialog(context);
      return created != null ? [created] : [];
    }
  }

  Future<Map<String, dynamic>?> _showQuickTextAttachmentFallbackDialog(
      BuildContext context) async {
    final nameCtrl = TextEditingController(text: 'sop-checklist.txt');
    final bodyCtrl = TextEditingController();
    return showDialog<Map<String, dynamic>>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Attach Text / Checklist File'),
        content: SizedBox(
          width: 460,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: nameCtrl,
                decoration: const InputDecoration(
                  labelText: 'File Name',
                  hintText: 'e.g., delivery-checklist.txt',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: bodyCtrl,
                maxLines: 5,
                decoration: const InputDecoration(
                  labelText: 'File Contents',
                  border: OutlineInputBorder(),
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              final text = bodyCtrl.text;
              final bytes = utf8.encode(text);
              final b64 = base64Encode(bytes);
              final fName = nameCtrl.text.trim().isEmpty
                  ? 'note.txt'
                  : nameCtrl.text.trim();
              Navigator.pop(ctx, <String, dynamic>{
                'fileName': fName,
                'mimeType': 'text/plain',
                'sizeBytes': bytes.length,
                'sizeLabel': OnboardingService.formatBytesLabel(bytes.length),
                'dataUrl': 'data:text/plain;base64,$b64',
                'textExcerpt':
                    text.length > 2500 ? text.substring(0, 2500) : text,
              });
            },
            child: const Text('Stage File'),
          ),
        ],
      ),
    );
  }

  Future<void> _submitQuestion([String? preset]) async {
    final q = (preset ?? _askCtrl.text).trim();
    if (q.isEmpty) return;
    if (preset != null) _askCtrl.text = preset;
    setState(() => _asking = true);
    try {
      final res = await _svc.askQuestion(q);
      setState(() => _qaResult = res);
    } finally {
      if (mounted) setState(() => _asking = false);
    }
  }

  Future<void> _handleAddKb() async {
    final title = _kbTitleCtrl.text.trim();
    final direct = _kbDirectCtrl.text.trim();
    if (title.isEmpty || direct.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please enter both a Title and Quick Direct Answer.'),
        ),
      );
      return;
    }
    if (_selectedKbCategories.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please select at least one category.'),
        ),
      );
      return;
    }
    setState(() => _submittingKb = true);
    try {
      final selectedList = _selectedKbCategories.toList();
      final stagedCopy = List<Map<String, dynamic>>.from(_stagedKbFiles);
      final res = await _svc.submitKbEntry(
        title: title,
        categories: selectedList,
        category: selectedList.join(' • '),
        tags: _kbTagsCtrl.text.trim(),
        directAnswer: direct,
        content: _kbContentCtrl.text.trim().isEmpty
            ? direct
            : _kbContentCtrl.text.trim(),
        guestName: _kbGuestNameCtrl.text.trim(),
        attachments: stagedCopy,
      );
      final published = res['publishedImmediately'] == true;
      final adminCount =
          res['notifiedAdminCount'] ?? res['notifiedAdminsCount'] ?? 1;
      _kbTitleCtrl.clear();
      _kbTagsCtrl.clear();
      _kbDirectCtrl.clear();
      _kbContentCtrl.clear();
      if (mounted) {
        setState(() {
          _stagedKbFiles.clear();
          _selectedKbCategories
            ..clear()
            ..add('CRM & Systems');
          _showAddForm = false;
        });
        final fileNote = stagedCopy.isNotEmpty
            ? ' (${stagedCopy.length} attached file${stagedCopy.length == 1 ? '' : 's'} saved)'
            : '';
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              published
                  ? 'Published to Knowledge Base$fileNote and synced to all users immediately!'
                  : 'Submitted$fileNote! Approval alert sent to $adminCount Admin(s) in Admin Alerts & Manager Hub.',
            ),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _submittingKb = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final prompts = [
      'How do I log into CDK CRM on mobile?',
      'What are the required call disclosures?',
      'When do I push to AutoFi & get trade keys?',
      'VinSolutions mobile vs desktop rules?',
      'What if store internet goes down?',
    ];

    return ListenableBuilder(
      listenable: _svc,
      builder: (context, _) {
        final isGuest = _svc.isGuestMode && _svc.currentUser == null;
        final isAdmin = !isGuest && _svc.currentUser?['roleType'] == 'admin';
        final myPending = _svc.myPendingKbSubmissions;
        final myPendingEdits = _svc.myPendingKbEditSuggestions;

        return ListView(
          padding: const EdgeInsets.all(18),
          children: [
            if (isGuest) ...[
              Card(
                color: const Color(0xFFEFF6FF),
                margin: const EdgeInsets.only(bottom: 14),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Row(
                    children: [
                      const Icon(Icons.info_outline,
                          color: Color(0xFF1D4ED8), size: 22),
                      const SizedBox(width: 12),
                      const Expanded(
                        child: Text(
                          'Guest Knowledge Base Mode (Login Skipped): Search all SOPs, view upload dates, and suggest edits immediately. Personal notifications and onboarding milestone updates are paused until you sign in.',
                          style: TextStyle(fontSize: 12.5, height: 1.4),
                        ),
                      ),
                      const SizedBox(width: 10),
                      FilledButton.tonalIcon(
                        onPressed: _svc.exitGuestMode,
                        icon: const Icon(Icons.login, size: 16),
                        label: const Text('Sign In'),
                      ),
                    ],
                  ),
                ),
              ),
            ],
            Card(
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 10,
                      runSpacing: 10,
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        const Text(
                          'Ask Any Question in Plain English',
                          style: TextStyle(
                              fontSize: 18, fontWeight: FontWeight.w800),
                        ),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            ActionChip(
                              avatar: const Icon(Icons.sync,
                                  size: 16, color: Color(0xFF166534)),
                              label: Text(
                                _svc.lastKbSyncedAt.isNotEmpty
                                    ? 'Live Synced (${_svc.lastKbSyncedAt})'
                                    : 'Live Synced',
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: Color(0xFF166534),
                                ),
                              ),
                              backgroundColor: const Color(0xFFDCFCE7),
                              onPressed: () async {
                                await _svc.syncKnowledgeBaseNow();
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                      content: Text(
                                          'Knowledge Base & SOP Library synced with latest updates.'),
                                      duration: Duration(seconds: 2),
                                    ),
                                  );
                                }
                              },
                            ),
                            FilledButton.tonalIcon(
                              onPressed: () =>
                                  setState(() => _showAddForm = !_showAddForm),
                              icon: Icon(_showAddForm
                                  ? Icons.close
                                  : Icons.post_add_outlined),
                              label: Text(_showAddForm
                                  ? 'Close Editor'
                                  : '+ Add to Knowledge Base'),
                            ),
                          ],
                        ),
                      ],
                    ),
                    if (_showAddForm) ...[
                      const SizedBox(height: 16),
                      Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF8FAFC),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFFD8E1EC)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              isAdmin
                                  ? 'Add Official Knowledge Base Entry (Immediate Sync)'
                                  : 'Contribute Knowledge Base Entry (Admin Approval Required)',
                              style: const TextStyle(
                                  fontSize: 15, fontWeight: FontWeight.w800),
                            ),
                            const SizedBox(height: 6),
                            Container(
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: isAdmin
                                    ? const Color(0xFFDCFCE7)
                                    : const Color(0xFFFEF3C7),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Text(
                                isAdmin
                                    ? 'Admin Direct Publish: Because you are signed in as an Admin, this entry syncs immediately across all devices and Guest searches.'
                                    : 'Approval Notification: Submitting sends an alert to all Admins in the Admin Alerts section and Manager Hub for immediate review.',
                                style: const TextStyle(
                                    fontSize: 12.5, height: 1.4),
                              ),
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _kbTitleCtrl,
                              decoration: const InputDecoration(
                                labelText: 'Topic / SOP Title',
                                hintText:
                                    'e.g., Boulevard Lincoln EV Delivery Charging Protocol',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 10),
                            const Text(
                              'Categories (Choose one or more)',
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: _kbCategories.map((c) {
                                final isSelected =
                                    _selectedKbCategories.contains(c);
                                return FilterChip(
                                  label: Text(c),
                                  selected: isSelected,
                                  onSelected: (selected) {
                                    setState(() {
                                      if (selected) {
                                        _selectedKbCategories.add(c);
                                      } else {
                                        _selectedKbCategories.remove(c);
                                      }
                                    });
                                  },
                                );
                              }).toList(),
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              controller: _kbTagsCtrl,
                              decoration: const InputDecoration(
                                labelText: 'Search Keywords (comma-separated)',
                                hintText:
                                    'e.g., ev, charger, delivery, boulevard',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              controller: _kbDirectCtrl,
                              maxLines: 2,
                              decoration: const InputDecoration(
                                labelText:
                                    'Quick Direct Answer (spoken/shown immediately in Ask KB)',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              controller: _kbContentCtrl,
                              maxLines: 4,
                              decoration: const InputDecoration(
                                labelText:
                                    'Full Step-by-Step SOP / Additional Context (optional)',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            if (isGuest) ...[
                              const SizedBox(height: 10),
                              TextField(
                                controller: _kbGuestNameCtrl,
                                decoration: const InputDecoration(
                                  labelText: 'Your Name / Store (Optional)',
                                  hintText: 'e.g., Jordan • Service Lane',
                                  border: OutlineInputBorder(),
                                ),
                              ),
                            ],
                            const SizedBox(height: 12),
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: Colors.white,
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(
                                  color: const Color(0xFF93C5FD),
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Wrap(
                                    spacing: 10,
                                    runSpacing: 8,
                                    alignment: WrapAlignment.spaceBetween,
                                    crossAxisAlignment:
                                        WrapCrossAlignment.center,
                                    children: [
                                      const Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            'Attach Files (Optional)',
                                            style: TextStyle(
                                              fontSize: 13,
                                              fontWeight: FontWeight.w800,
                                            ),
                                          ),
                                          Text(
                                            'PDFs, PNG/JPG screenshots, Excel/CSV sheets, Word/text checklists (up to 15 MB each)',
                                            style: TextStyle(
                                              fontSize: 11.5,
                                              color: Colors.black54,
                                            ),
                                          ),
                                        ],
                                      ),
                                      OutlinedButton.icon(
                                        onPressed: _submittingKb
                                            ? null
                                            : () async {
                                                try {
                                                  final picked =
                                                      await _pickOrComposeFiles(
                                                          context);
                                                  if (picked.isNotEmpty &&
                                                      mounted) {
                                                    setState(() {
                                                      _stagedKbFiles
                                                          .addAll(picked);
                                                    });
                                                  }
                                                } catch (e) {
                                                  if (context.mounted) {
                                                    ScaffoldMessenger.of(
                                                            context)
                                                        .showSnackBar(
                                                      SnackBar(
                                                          content: Text(
                                                              e.toString())),
                                                    );
                                                  }
                                                }
                                              },
                                        icon: const Icon(Icons.attach_file,
                                            size: 17),
                                        label: const Text('Choose Files'),
                                      ),
                                    ],
                                  ),
                                  if (_stagedKbFiles.isNotEmpty) ...[
                                    const SizedBox(height: 8),
                                    Wrap(
                                      spacing: 6,
                                      runSpacing: 6,
                                      children: List.generate(
                                          _stagedKbFiles.length, (idx) {
                                        final f = _stagedKbFiles[idx];
                                        final fName =
                                            (f['fileName'] ?? 'file').toString();
                                        final sizeLbl =
                                            (f['sizeLabel'] ?? '').toString();
                                        return InputChip(
                                          avatar: Icon(
                                            iconForMime(
                                              (f['mimeType'] ?? '').toString(),
                                              fName,
                                            ),
                                            size: 16,
                                            color: const Color(0xFF1363C6),
                                          ),
                                          label: Text(
                                            sizeLbl.isNotEmpty
                                                ? '$fName ($sizeLbl)'
                                                : fName,
                                            style:
                                                const TextStyle(fontSize: 12),
                                          ),
                                          onDeleted: _submittingKb
                                              ? null
                                              : () {
                                                  setState(() {
                                                    _stagedKbFiles
                                                        .removeAt(idx);
                                                  });
                                                },
                                        );
                                      }),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                            const SizedBox(height: 12),
                            FilledButton.icon(
                              onPressed: _submittingKb ? null : _handleAddKb,
                              icon: Icon(isAdmin
                                  ? Icons.publish_outlined
                                  : Icons.send_outlined),
                              label: Text(_submittingKb
                                  ? 'Saving...'
                                  : isAdmin
                                      ? 'Publish & Sync Immediately to All Users'
                                      : 'Submit & Notify Admins for Approval'),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _askCtrl,
                            onChanged: (val) {
                              if (val.trim().isEmpty && _qaResult != null) {
                                setState(() => _qaResult = null);
                              } else {
                                setState(() {});
                              }
                            },
                            onSubmitted: (_) => _submitQuestion(),
                            decoration: InputDecoration(
                              hintText:
                                  'e.g., How do I transfer an existing customer in VinSolutions?',
                              border: const OutlineInputBorder(),
                              suffixIcon: (_askCtrl.text.isNotEmpty ||
                                      _qaResult != null)
                                  ? IconButton(
                                      tooltip: 'Clear question & answer',
                                      icon: const Icon(Icons.close),
                                      onPressed: () {
                                        setState(() {
                                          _askCtrl.clear();
                                          _qaResult = null;
                                        });
                                      },
                                    )
                                  : null,
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        FilledButton(
                          onPressed: _asking ? null : () => _submitQuestion(),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            child: Text(_asking ? '...' : 'Ask'),
                          ),
                        ),
                      ],
                    ),
                    if (_qaResult == null) ...[
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: prompts
                            .map((p) => ActionChip(
                                  label: Text(p,
                                      style: const TextStyle(fontSize: 12)),
                                  onPressed: () => _submitQuestion(p),
                                ))
                            .toList(),
                      ),
                    ],
                    if (_qaResult != null) ...[
                      const Divider(height: 24),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              _qaResult!['query'].toString(),
                              style: const TextStyle(
                                  fontWeight: FontWeight.w700, fontSize: 15),
                            ),
                          ),
                          IconButton(
                            tooltip: 'Favorite Answer',
                            icon: Icon(
                              _svc.isFavorited(
                                      'qa', _qaResult!['query'].toString())
                                  ? Icons.star
                                  : Icons.star_border,
                              color: Colors.amber.shade800,
                            ),
                            onPressed: () async {
                              await _svc.toggleFavorite(
                                itemType: 'qa',
                                itemId: _qaResult!['query'].toString(),
                                title: 'Q: ${_qaResult!['query']}',
                                category: 'Q&A Answer',
                                summary: _qaResult!['answer'].toString(),
                              );
                              setState(() {});
                            },
                          ),
                        ],
                      ),
                      if (_qaResult!['primaryArticle'] is Map)
                        Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          children: [
                            TextButton.icon(
                              onPressed: () {
                                final pa = Map<String, dynamic>.from(
                                    _qaResult!['primaryArticle'] as Map);
                                final fullArt = _svc.articles.firstWhere(
                                  (a) =>
                                      a['id'].toString() ==
                                      pa['id'].toString(),
                                  orElse: () => pa,
                                );
                                _showAddFilesToRecordDialog(context, fullArt);
                              },
                              icon: const Icon(Icons.attach_file, size: 17),
                              label: const Text('Add Files'),
                            ),
                            TextButton.icon(
                              onPressed: () {
                                final pa = Map<String, dynamic>.from(
                                    _qaResult!['primaryArticle'] as Map);
                                final fullArt = _svc.articles.firstWhere(
                                  (a) =>
                                      a['id'].toString() ==
                                      pa['id'].toString(),
                                  orElse: () => pa,
                                );
                                _showSuggestEditDialog(context, fullArt);
                              },
                              icon: const Icon(Icons.edit_note_outlined,
                                  size: 18),
                              label: const Text('Suggest Edit'),
                            ),
                            if (_svc.currentUser?['roleType'] == 'admin')
                              TextButton.icon(
                                style: TextButton.styleFrom(
                                  foregroundColor: Colors.red.shade700,
                                ),
                                onPressed: () {
                                  final pa = Map<String, dynamic>.from(
                                      _qaResult!['primaryArticle'] as Map);
                                  final fullArt = _svc.articles.firstWhere(
                                    (a) =>
                                        a['id'].toString() ==
                                        pa['id'].toString(),
                                    orElse: () => pa,
                                  );
                                  _confirmDeleteKbArticle(context, fullArt);
                                },
                                icon: const Icon(Icons.delete_outline, size: 18),
                                label: const Text('Delete'),
                              ),
                          ],
                        ),
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 10, vertical: 4),
                            decoration: BoxDecoration(
                              color: const Color(0xFFDCFCE7),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(Icons.event_available_outlined,
                                    size: 16, color: Color(0xFF166534)),
                                const SizedBox(width: 5),
                                Flexible(
                                  child: Text(
                                    'Uploaded / Updated: ${OnboardingService.formatKbDate(_qaResult)}',
                                    style: const TextStyle(
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w700,
                                      color: Color(0xFF166534),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          if (_qaResult!['primaryArticle'] is Map &&
                              (_qaResult!['primaryArticle']['category'] ?? '')
                                  .toString()
                                  .isNotEmpty)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 10, vertical: 4),
                              decoration: BoxDecoration(
                                color: const Color(0xFFE0ECFF),
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Text(
                                _qaResult!['primaryArticle']['category']
                                    .toString(),
                                style: const TextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w700,
                                  color: Color(0xFF1363C6),
                                ),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF0F7FF),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          _qaResult!['answer'].toString(),
                          style: const TextStyle(height: 1.5),
                        ),
                      ),
                      Builder(
                        builder: (ctx) {
                          final paId = _qaResult!['primaryArticle'] is Map
                              ? (_qaResult!['primaryArticle']['id'] ?? '')
                                  .toString()
                              : '';
                          final livePrimary = paId.isNotEmpty
                              ? _svc.articles.firstWhere(
                                  (a) => a['id'].toString() == paId,
                                  orElse: () => _qaResult!,
                                )
                              : _qaResult!;
                          final qaAtts = extractAttachments(livePrimary);
                          if (qaAtts.isEmpty) return const SizedBox.shrink();
                          return Padding(
                            padding: const EdgeInsets.only(top: 10),
                            child: _buildAttachmentChips(
                              context,
                              qaAtts,
                              articleId: paId.isNotEmpty ? paId : null,
                            ),
                          );
                        },
                      ),
                      if ((_qaResult!['citations'] as List? ?? [])
                          .isNotEmpty) ...[
                        const SizedBox(height: 10),
                        const Text(
                          'Matched Sources (Tap to compare upload dates & full guides):',
                          style: TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w700,
                              color: Colors.black54),
                        ),
                        const SizedBox(height: 6),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: (_qaResult!['citations'] as List)
                              .whereType<Map>()
                              .map((rawCit) {
                            final cit = Map<String, dynamic>.from(rawCit);
                            final citDate =
                                OnboardingService.formatKbDate(cit);
                            return ActionChip(
                              label: Text(
                                '${cit['title']} • Updated $citDate',
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 12.5),
                              ),
                              onPressed: () {
                                final fullArt = _svc.articles.firstWhere(
                                  (a) =>
                                      a['id'].toString() ==
                                      cit['id'].toString(),
                                  orElse: () => cit,
                                );
                                _showArticleDialog(context, fullArt);
                              },
                            );
                          }).toList(),
                        ),
                      ],
                    ],
                  ],
                ),
              ),
            ),
            if (!isAdmin &&
                (myPending.isNotEmpty || myPendingEdits.isNotEmpty)) ...[
              const SizedBox(height: 12),
              Card(
                color: const Color(0xFFFFFBEB),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Your Knowledge Base Contributions & Suggested Edits Awaiting Admin Review (${myPending.length + myPendingEdits.length})',
                        style: const TextStyle(
                            fontWeight: FontWeight.w800, fontSize: 14),
                      ),
                      const SizedBox(height: 6),
                      ...myPending.map((p) {
                        final pAtts = extractAttachments(p);
                        return Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: const Color(0xFFFDE68A)),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Wrap(
                                spacing: 8,
                                runSpacing: 6,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  Text(
                                    '[New Entry] ${p['title']} (${p['category']}) • Uploaded ${OnboardingService.formatKbDate(p)} — Sent to Admins',
                                    style: const TextStyle(
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.w600),
                                  ),
                                  OutlinedButton.icon(
                                    style: OutlinedButton.styleFrom(
                                      minimumSize: const Size(46, 46),
                                      padding: const EdgeInsets.symmetric(
                                          horizontal: 14, vertical: 10),
                                    ),
                                    onPressed: () =>
                                        _showAddFilesToRecordDialog(context, p),
                                    icon:
                                        const Icon(Icons.attach_file, size: 19),
                                    label: const Text(
                                      'Add Files',
                                      style: TextStyle(fontSize: 13.5),
                                    ),
                                  ),
                                ],
                              ),
                              if (pAtts.isNotEmpty) ...[
                                const SizedBox(height: 8),
                                _buildAttachmentChips(
                                  context,
                                  pAtts,
                                  articleId: p['id'].toString(),
                                ),
                              ],
                            ],
                          ),
                        );
                      }),
                      ...myPendingEdits.map((s) => Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: Text(
                              '• [Suggested Edit] ${s['proposedTitle'] ?? s['originalTitle']} • Submitted ${OnboardingService.formatKbDate(s)} — In Admin Alerts queue',
                              style: const TextStyle(fontSize: 13.5),
                            ),
                          )),
                    ],
                  ),
                ),
              ),
            ],
            const SizedBox(height: 16),
            const Text(
              'Knowledge Base & SOP Library',
              style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 10),
            ..._svc.articles.map((art) {
              final id = art['id'].toString();
              final fav = _svc.isFavorited('kb_article', id);
              final dateLabel = OnboardingService.formatKbDate(art);
              final artAtts = extractAttachments(art);
              return Card(
                margin: const EdgeInsets.only(bottom: 14),
                child: ListTile(
                  title: Text(
                    art['title'].toString(),
                    style: const TextStyle(
                        fontSize: 16.5, fontWeight: FontWeight.w800),
                  ),
                  subtitle: Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '${art['category']} • Updated: $dateLabel${artAtts.isNotEmpty ? ' • ${artAtts.length} file${artAtts.length == 1 ? '' : 's'}' : ''}',
                          style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF1363C6),
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          (art['directAnswer'] ?? art['summary'] ?? '')
                              .toString(),
                          maxLines: 3,
                          overflow: TextOverflow.ellipsis,
                        ),
                        if (artAtts.isNotEmpty) ...[
                          const SizedBox(height: 10),
                          _buildAttachmentChips(
                            context,
                            artAtts,
                            articleId: id,
                          ),
                        ],
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 10,
                          runSpacing: 8,
                          children: [
                            OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(
                                minimumSize: const Size(46, 46),
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 14, vertical: 10),
                              ),
                              onPressed: () =>
                                  _showAddFilesToRecordDialog(context, art),
                              icon: const Icon(Icons.attach_file, size: 19),
                              label: Text(
                                artAtts.isNotEmpty
                                    ? 'Add Files (${artAtts.length})'
                                    : 'Add Files',
                                style: const TextStyle(fontSize: 13.5),
                              ),
                            ),
                            OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(
                                minimumSize: const Size(46, 46),
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 14, vertical: 10),
                              ),
                              onPressed: () =>
                                  _showSuggestEditDialog(context, art),
                              icon:
                                  const Icon(Icons.edit_note_outlined, size: 20),
                              label: const Text(
                                'Suggest Edit',
                                style: TextStyle(fontSize: 13.5),
                              ),
                            ),
                            if (_svc.currentUser?['roleType'] == 'admin')
                              OutlinedButton.icon(
                                style: OutlinedButton.styleFrom(
                                  minimumSize: const Size(46, 46),
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 14, vertical: 10),
                                  foregroundColor: Colors.red.shade700,
                                ),
                                onPressed: () =>
                                    _confirmDeleteKbArticle(context, art),
                                icon:
                                    const Icon(Icons.delete_outline, size: 20),
                                label: const Text(
                                  'Delete',
                                  style: TextStyle(fontSize: 13.5),
                                ),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  trailing: IconButton(
                    icon: Icon(
                      fav ? Icons.star : Icons.star_border,
                      color: fav ? Colors.amber.shade800 : null,
                    ),
                    onPressed: () async {
                      await _svc.toggleFavorite(
                        itemType: 'kb_article',
                        itemId: id,
                        title: art['title'].toString(),
                        category: art['category'].toString(),
                        summary: (art['directAnswer'] ?? '').toString(),
                      );
                      setState(() {});
                    },
                  ),
                  onTap: () => _showArticleDialog(context, art),
                ),
              );
            }),
          ],
        );
      },
    );
  }

  Future<void> _downloadSingleAttachment(
    BuildContext context,
    Map<String, dynamic> att,
  ) async {
    final fName = (att['fileName'] ?? 'file').toString();
    try {
      final saved = await _svc.saveAttachmentToDevice(att);
      if (saved && context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Downloaded "$fName" to device!')),
        );
      }
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    }
  }

  Future<void> _downloadAllAttachments(
    BuildContext context,
    List<Map<String, dynamic>> attachments,
  ) async {
    int count = 0;
    for (final att in attachments) {
      try {
        final saved = await _svc.saveAttachmentToDevice(att);
        if (saved) count++;
      } catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(e.toString())),
          );
        }
        break;
      }
    }
    if (count > 0 && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
              'Downloaded $count associated file${count == 1 ? '' : 's'} to device!'),
        ),
      );
    }
  }

  Widget _buildAttachmentChips(
    BuildContext context,
    List<Map<String, dynamic>> attachments, {
    String? articleId,
  }) {
    if (attachments.isEmpty) return const SizedBox.shrink();
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        ...attachments.map((att) {
          final fName = (att['fileName'] ?? 'file').toString();
          final sizeLbl = (att['sizeLabel'] ?? '').toString();
          return Container(
            decoration: BoxDecoration(
              color: const Color(0xFFF0F7FF),
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: const Color(0xFF93C5FD), width: 1.3),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Flexible(
                  child: InkWell(
                    borderRadius: const BorderRadius.horizontal(
                      left: Radius.circular(999),
                    ),
                    onTap: () => _showAttachmentPreviewDialog(
                      context,
                      att,
                      articleId:
                          articleId ?? (att['articleId'] ?? '').toString(),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 13, vertical: 11),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            iconForMime(
                                (att['mimeType'] ?? '').toString(), fName),
                            size: 19,
                            color: const Color(0xFF1363C6),
                          ),
                          const SizedBox(width: 6),
                          Flexible(
                            child: ConstrainedBox(
                              constraints:
                                  const BoxConstraints(maxWidth: 220),
                              child: Text(
                                sizeLbl.isNotEmpty
                                    ? '$fName ($sizeLbl)'
                                    : fName,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                Container(
                  width: 1.2,
                  height: 36,
                  color: const Color(0xFF93C5FD),
                ),
                InkWell(
                  borderRadius: const BorderRadius.horizontal(
                    right: Radius.circular(999),
                  ),
                  onTap: () => _downloadSingleAttachment(context, att),
                  child: const Padding(
                    padding:
                        EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.download_rounded,
                          size: 18,
                          color: Color(0xFF1363C6),
                        ),
                        SizedBox(width: 4),
                        Text(
                          'Download',
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w800,
                            color: Color(0xFF1363C6),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          );
        }),
        if (attachments.length > 1)
          ActionChip(
            avatar: const Icon(
              Icons.download_for_offline_outlined,
              size: 19,
              color: Color(0xFF166534),
            ),
            backgroundColor: const Color(0xFFDCFCE7),
            label: Text(
              'Download All (${attachments.length})',
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: Color(0xFF166534),
              ),
            ),
            onPressed: () => _downloadAllAttachments(context, attachments),
          ),
      ],
    );
  }

  void _showAttachmentPreviewDialog(
    BuildContext context,
    Map<String, dynamic> attMeta, {
    String? articleId,
  }) {
    showDialog(
      context: context,
      builder: (dialogCtx) => FutureBuilder<Map<String, dynamic>>(
        future: _svc.fetchFullKbAttachment(attMeta),
        builder: (ctx, snap) {
          final att = snap.data ?? attMeta;
          final fName = (att['fileName'] ?? 'attachment').toString();
          final mime =
              (att['mimeType'] ?? 'application/octet-stream').toString();
          final sizeLbl = (att['sizeLabel'] ?? '').toString();
          final uploader =
              (att['uploadedByName'] ?? 'Preston Knowledge Base').toString();
          final uploadedDate = OnboardingService.formatKbDate(att);
          final dataUrl = (att['dataUrl'] ?? '').toString();
          final excerpt = (att['textExcerpt'] ?? '').toString();

          Uint8List? decodedBytes;
          if (dataUrl.isNotEmpty) {
            final comma = dataUrl.indexOf(',');
            if (comma >= 0 && comma + 1 < dataUrl.length) {
              try {
                decodedBytes = base64Decode(dataUrl.substring(comma + 1));
              } catch (_) {}
            }
          }

          final isImage = mime.toLowerCase().startsWith('image/') &&
              decodedBytes != null &&
              decodedBytes.isNotEmpty;
          final isTextLike = mime.toLowerCase().startsWith('text/') ||
              mime.toLowerCase().contains('json') ||
              mime.toLowerCase().contains('csv') ||
              excerpt.isNotEmpty;
          String textPreview = excerpt;
          if (textPreview.isEmpty && isTextLike && decodedBytes != null) {
            try {
              textPreview = utf8.decode(decodedBytes, allowMalformed: true);
            } catch (_) {}
          }

          final canDelete = att['isBuiltIn'] != true &&
              (articleId ?? '').isNotEmpty &&
              (att['id'] ?? '').toString().isNotEmpty &&
              (_svc.currentUser?['roleType'] == 'admin' ||
                  ((_svc.currentUser?['id'] ?? '').toString().isNotEmpty &&
                      _svc.currentUser?['id'] == att['uploadedByUserId']));

          return AlertDialog(
            title: Text(fName),
            content: SizedBox(
              width: 560,
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF8FAFC),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: const Color(0xFFD8E1EC)),
                      ),
                      child: Text(
                        'Type: $mime${sizeLbl.isNotEmpty ? ' • Size: $sizeLbl' : ''}\nSource: $uploader • $uploadedDate',
                        style: const TextStyle(fontSize: 12, height: 1.45),
                      ),
                    ),
                    const SizedBox(height: 12),
                    if (snap.connectionState == ConnectionState.waiting &&
                        dataUrl.isEmpty)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 24),
                        child: Center(child: CircularProgressIndicator()),
                      )
                    else if (isImage)
                      ClipRRect(
                        borderRadius: BorderRadius.circular(8),
                        child: Image.memory(
                          decodedBytes,
                          fit: BoxFit.contain,
                        ),
                      )
                    else if (textPreview.isNotEmpty)
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF0F7FF),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: SelectableText(
                          textPreview,
                          style: const TextStyle(
                              fontSize: 12.5,
                              fontFamily: 'monospace',
                              height: 1.45),
                        ),
                      )
                    else
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF0F7FF),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Column(
                          children: [
                            Icon(iconForMime(mime, fName),
                                size: 42, color: const Color(0xFF1363C6)),
                            const SizedBox(height: 8),
                            Text(
                              'Ready to download "$fName" to your device.',
                              textAlign: TextAlign.center,
                              style:
                                  const TextStyle(fontWeight: FontWeight.w600),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            ),
            actions: [
              if (canDelete)
                TextButton.icon(
                  style: TextButton.styleFrom(
                    foregroundColor: Colors.red.shade700,
                  ),
                  onPressed: () async {
                    try {
                      await _svc.deleteKbAttachment(
                        articleId!,
                        att['id'].toString(),
                      );
                      if (dialogCtx.mounted) Navigator.pop(dialogCtx);
                      if (context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                              content: Text('Removed attachment "$fName".')),
                        );
                      }
                    } catch (e) {
                      if (context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(content: Text(e.toString())),
                        );
                      }
                    }
                  },
                  icon: const Icon(Icons.delete_outline, size: 17),
                  label: const Text('Remove'),
                ),
              FilledButton.icon(
                onPressed: dataUrl.isEmpty &&
                        snap.connectionState == ConnectionState.waiting
                    ? null
                    : () => _downloadSingleAttachment(context, att),
                icon: const Icon(Icons.download_rounded, size: 17),
                label: const Text('Download File'),
              ),
              TextButton(
                onPressed: () => Navigator.pop(dialogCtx),
                child: const Text('Close'),
              ),
            ],
          );
        },
      ),
    );
  }

  void _showAddFilesToRecordDialog(
    BuildContext context,
    Map<String, dynamic> art,
  ) {
    final staged = <Map<String, dynamic>>[];
    final guestNameCtrl = TextEditingController();
    final isGuest = _svc.isGuestMode && _svc.currentUser == null;
    bool uploading = false;

    showDialog(
      context: context,
      builder: (dialogCtx) => StatefulBuilder(
        builder: (ctx, setDialogState) {
          final artId = art['id'].toString();
          final liveArt = _svc.articles.firstWhere(
            (a) => a['id'].toString() == artId,
            orElse: () => _svc.myPendingKbSubmissions.firstWhere(
              (p) => p['id'].toString() == artId,
              orElse: () => art,
            ),
          );
          final existingAtts = extractAttachments(liveArt);

          return AlertDialog(
            title: Text('Add Files to "${liveArt['title']}"'),
            content: SizedBox(
              width: 540,
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF0F7FF),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: const Text(
                        'Attach supporting PDFs, images/screenshots, spreadsheets, or SOP checklists directly to this Knowledge Base record. Newly added files sync immediately and update the record\'s Uploaded / Updated date.',
                        style: TextStyle(fontSize: 12.5, height: 1.4),
                      ),
                    ),
                    if (existingAtts.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      Text(
                        'Associated Files (${existingAtts.length}):',
                        style: const TextStyle(
                            fontSize: 12.5, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 6),
                      _buildAttachmentChips(
                        context,
                        existingAtts,
                        articleId: artId,
                      ),
                    ],
                    if (isGuest) ...[
                      const SizedBox(height: 12),
                      TextField(
                        controller: guestNameCtrl,
                        decoration: const InputDecoration(
                          labelText: 'Your Name / Store (Optional)',
                          hintText: 'e.g., Jordan • Service Lane',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    OutlinedButton.icon(
                      onPressed: uploading
                          ? null
                          : () async {
                              try {
                                final picked =
                                    await _pickOrComposeFiles(context);
                                if (picked.isNotEmpty) {
                                  setDialogState(() {
                                    staged.addAll(picked);
                                  });
                                }
                              } catch (e) {
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(content: Text(e.toString())),
                                  );
                                }
                              }
                            },
                      icon: const Icon(Icons.attach_file, size: 18),
                      label: const Text(
                          'Choose Files (PDF, Images, Sheets, Docs)'),
                    ),
                    if (staged.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      Text(
                        'Ready to Upload (${staged.length}):',
                        style: const TextStyle(
                            fontSize: 12.5, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: List.generate(staged.length, (idx) {
                          final f = staged[idx];
                          final fName = (f['fileName'] ?? 'file').toString();
                          final sizeLbl = (f['sizeLabel'] ?? '').toString();
                          return InputChip(
                            avatar: Icon(
                              iconForMime(
                                  (f['mimeType'] ?? '').toString(), fName),
                              size: 16,
                              color: const Color(0xFF166534),
                            ),
                            label: Text(
                              sizeLbl.isNotEmpty ? '$fName ($sizeLbl)' : fName,
                              style: const TextStyle(fontSize: 12),
                            ),
                            onDeleted: uploading
                                ? null
                                : () {
                                    setDialogState(() {
                                      staged.removeAt(idx);
                                    });
                                  },
                          );
                        }),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: uploading ? null : () => Navigator.pop(dialogCtx),
                child: const Text('Cancel'),
              ),
              FilledButton.icon(
                onPressed: uploading || staged.isEmpty
                    ? null
                    : () async {
                        setDialogState(() => uploading = true);
                        try {
                          await _svc.addAttachmentsToKbRecord(
                            articleId: artId,
                            attachments: List<Map<String, dynamic>>.from(staged),
                            guestName: guestNameCtrl.text.trim(),
                          );
                          if (dialogCtx.mounted) Navigator.pop(dialogCtx);
                          if (context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Text(
                                  'Attached ${staged.length} file${staged.length == 1 ? '' : 's'} to "${liveArt['title']}" — synced immediately!',
                                ),
                              ),
                            );
                          }
                        } catch (e) {
                          setDialogState(() => uploading = false);
                          if (context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(content: Text(e.toString())),
                            );
                          }
                        }
                      },
                icon: const Icon(Icons.cloud_upload_outlined, size: 17),
                label: Text(uploading
                    ? 'Uploading...'
                    : 'Upload & Attach ${staged.isEmpty ? 'Files' : '(${staged.length})'}'),
              ),
            ],
          );
        },
      ),
    );
  }

  void _showArticleDialog(BuildContext context, Map<String, dynamic> art) {
    final artId = art['id'].toString();
    showDialog(
      context: context,
      builder: (dialogCtx) => ListenableBuilder(
        listenable: _svc,
        builder: (ctx, _) {
          final liveArt = _svc.articles.firstWhere(
            (a) => a['id'].toString() == artId,
            orElse: () => art,
          );
          final dateLabel = OnboardingService.formatKbDate(liveArt);
          final atts = extractAttachments(liveArt);
          return AlertDialog(
            title: Text(liveArt['title'].toString()),
            content: SizedBox(
              width: 560,
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF0F7FF),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Uploaded / Updated: $dateLabel',
                            style: const TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w800,
                              color: Color(0xFF166534),
                            ),
                          ),
                          if ((liveArt['category'] ?? '')
                              .toString()
                              .isNotEmpty) ...[
                            const SizedBox(height: 2),
                            Text(
                              'Categories: ${liveArt['category']}',
                              style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: Color(0xFF1363C6)),
                            ),
                          ],
                          if ((liveArt['source'] ?? '')
                              .toString()
                              .isNotEmpty) ...[
                            const SizedBox(height: 2),
                            Text(
                              'Source: ${liveArt['source']}',
                              style: const TextStyle(
                                  fontSize: 11.5, color: Colors.black54),
                            ),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      '${liveArt['directAnswer'] ?? ''}\n\n${liveArt['content'] ?? ''}',
                      style: const TextStyle(height: 1.5),
                    ),
                    const Divider(height: 22),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          'Associated & Attached Files (${atts.length})',
                          style: const TextStyle(
                              fontSize: 13, fontWeight: FontWeight.w800),
                        ),
                        TextButton.icon(
                          onPressed: () =>
                              _showAddFilesToRecordDialog(context, liveArt),
                          icon: const Icon(Icons.attach_file, size: 16),
                          label: const Text('Add Files'),
                        ),
                      ],
                    ),
                    if (atts.isEmpty)
                      const Text(
                        'No separate files attached yet. Tap "Download Guide (.md)" below to save this guide, or tap "Add Files" to attach PDFs, images, or spreadsheets.',
                        style: TextStyle(fontSize: 12, color: Colors.black54),
                      )
                    else
                      _buildAttachmentChips(
                        context,
                        atts,
                        articleId: artId,
                      ),
                  ],
                ),
              ),
            ),
            actions: [
              TextButton.icon(
                onPressed: () async {
                  try {
                    final saved = await _svc.saveKbGuideTextToDevice(liveArt);
                    if (saved && context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                            content: Text(
                                'Downloaded "${liveArt['title']}" guide!')),
                      );
                    }
                  } catch (e) {
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(content: Text(e.toString())),
                      );
                    }
                  }
                },
                icon: const Icon(Icons.download_rounded, size: 18),
                label: const Text('Download Guide (.md)'),
              ),
              TextButton.icon(
                onPressed: () => _showAddFilesToRecordDialog(context, liveArt),
                icon: const Icon(Icons.attach_file, size: 18),
                label: const Text('Add Files'),
              ),
              TextButton.icon(
                onPressed: () {
                  Navigator.pop(dialogCtx);
                  _showSuggestEditDialog(context, liveArt);
                },
                icon: const Icon(Icons.edit_note_outlined, size: 18),
                label: const Text('Suggest Edit'),
              ),
              if (_svc.currentUser?['roleType'] == 'admin')
                TextButton.icon(
                  style: TextButton.styleFrom(
                    foregroundColor: Colors.red.shade700,
                  ),
                  onPressed: () {
                    Navigator.pop(dialogCtx);
                    _confirmDeleteKbArticle(context, liveArt);
                  },
                  icon: const Icon(Icons.delete_outline, size: 18),
                  label: const Text('Delete'),
                ),
              TextButton(
                onPressed: () => Navigator.pop(dialogCtx),
                child: const Text('Close'),
              ),
            ],
          );
        },
      ),
    );
  }

  Future<void> _confirmDeleteKbArticle(
    BuildContext context,
    Map<String, dynamic> art, {
    VoidCallback? onDeleted,
  }) async {
    final id = (art['id'] ?? '').toString();
    final title = (art['title'] ?? id).toString();
    if (id.isEmpty) return;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Knowledge Entry?'),
        content: Text(
          'Permanently delete "$title" from the Knowledge Base & SOP Library?\n\n'
          'This removes the entry and its attached files across all devices and user accounts (logged in or Guest).',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: Colors.red.shade700,
            ),
            onPressed: () => Navigator.pop(ctx, true),
            icon: const Icon(Icons.delete_forever_outlined, size: 18),
            label: const Text('Delete Entry'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;

    try {
      await _svc.adminDeleteKbArticle(id);
      if ((_qaResult?['primaryArticle'] as Map?)?['id']?.toString() == id) {
        _qaResult = null;
      }
      onDeleted?.call();
      if (mounted) {
        setState(() {});
      }
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
                'Deleted "$title" and synced removal across all devices.'),
          ),
        );
      }
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    }
  }

  void _showSuggestEditDialog(BuildContext context, Map<String, dynamic> art) {
    final titleCtrl =
        TextEditingController(text: (art['title'] ?? '').toString());
    final rawTags = art['tags'];
    final tagsText = rawTags is List
        ? rawTags.map((t) => t.toString()).join(', ')
        : (rawTags ?? '').toString();
    final tagsCtrl = TextEditingController(text: tagsText);
    final directCtrl =
        TextEditingController(text: (art['directAnswer'] ?? '').toString());
    final contentCtrl =
        TextEditingController(text: (art['content'] ?? '').toString());
    final reasonCtrl = TextEditingController();
    final guestNameCtrl = TextEditingController();
    final stagedEditFiles = <Map<String, dynamic>>[];

    final initialCats = <String>{};
    if (art['categories'] is List) {
      for (final c in (art['categories'] as List)) {
        final s = c.toString().trim();
        if (s.isNotEmpty) initialCats.add(s);
      }
    }
    if (initialCats.isEmpty && (art['category'] ?? '').toString().isNotEmpty) {
      for (final c in art['category'].toString().split('•')) {
        final s = c.trim();
        if (s.isNotEmpty) initialCats.add(s);
      }
    }
    if (initialCats.isEmpty) initialCats.add('CRM & Systems');
    final isGuest = _svc.isGuestMode && _svc.currentUser == null;
    bool saving = false;

    showDialog(
      context: context,
      builder: (dialogCtx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text('Suggest Edit: ${art['title']}'),
          content: SizedBox(
            width: 560,
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEF3C7),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: const Text(
                      'Suggested edits are routed directly to Admin Alerts in the Admin section. Once approved by an Admin, the updated entry syncs immediately for all users.',
                      style: TextStyle(fontSize: 12.5, height: 1.4),
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (isGuest) ...[
                    TextField(
                      controller: guestNameCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Your Name / Store (Optional)',
                        hintText: 'e.g., Jordan • Service Lane',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 10),
                  ],
                  TextField(
                    controller: reasonCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: 'What Changed / Reason for Edit *',
                      hintText:
                          'e.g., Added new Lincoln loaner unit #LM26210 or updated CRM SLA',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: titleCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Proposed Title *',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 10),
                  const Text(
                    'Categories (Choose one or more)',
                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: _kbCategories.map((c) {
                      final selected = initialCats.contains(c);
                      return FilterChip(
                        label: Text(c),
                        selected: selected,
                        onSelected: (v) {
                          setDialogState(() {
                            if (v) {
                              initialCats.add(c);
                            } else if (initialCats.length > 1) {
                              initialCats.remove(c);
                            }
                          });
                        },
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: tagsCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Search Keywords (comma-separated)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: directCtrl,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      labelText: 'Proposed Quick Direct Answer *',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: contentCtrl,
                    maxLines: 4,
                    decoration: const InputDecoration(
                      labelText: 'Proposed Full Step-by-Step SOP / Details',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    onPressed: saving
                        ? null
                        : () async {
                            try {
                              final picked = await _pickOrComposeFiles(context);
                              if (picked.isNotEmpty) {
                                setDialogState(() {
                                  stagedEditFiles.addAll(picked);
                                });
                              }
                            } catch (_) {}
                          },
                    icon: const Icon(Icons.attach_file, size: 17),
                    label: const Text('Attach Supporting Files (Optional)'),
                  ),
                  if (stagedEditFiles.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: List.generate(stagedEditFiles.length, (idx) {
                        final f = stagedEditFiles[idx];
                        final fName = (f['fileName'] ?? 'file').toString();
                        final sizeLbl = (f['sizeLabel'] ?? '').toString();
                        return InputChip(
                          label: Text(
                            sizeLbl.isNotEmpty ? '$fName ($sizeLbl)' : fName,
                            style: const TextStyle(fontSize: 12),
                          ),
                          onDeleted: saving
                              ? null
                              : () {
                                  setDialogState(() {
                                    stagedEditFiles.removeAt(idx);
                                  });
                                },
                        );
                      }),
                    ),
                  ],
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: saving ? null : () => Navigator.pop(dialogCtx),
              child: const Text('Cancel'),
            ),
            FilledButton.icon(
              onPressed: saving
                  ? null
                  : () async {
                      if (reasonCtrl.text.trim().isEmpty ||
                          titleCtrl.text.trim().isEmpty ||
                          directCtrl.text.trim().isEmpty) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                            content: Text(
                                'Please provide a Reason, Proposed Title, and Quick Direct Answer.'),
                          ),
                        );
                        return;
                      }
                      setDialogState(() => saving = true);
                      try {
                        await _svc.suggestKbEdit(
                          articleId: art['id'].toString(),
                          proposedTitle: titleCtrl.text.trim(),
                          proposedCategories: initialCats.toList(),
                          proposedTags: tagsCtrl.text.trim(),
                          proposedDirectAnswer: directCtrl.text.trim(),
                          proposedContent: contentCtrl.text.trim(),
                          reason: reasonCtrl.text.trim(),
                          guestName: guestNameCtrl.text.trim(),
                          attachments: stagedEditFiles,
                        );
                        if (dialogCtx.mounted) Navigator.pop(dialogCtx);
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(
                                  'Suggested edit for "${art['title']}" sent to Admin Alerts for review!'),
                            ),
                          );
                        }
                      } catch (e) {
                        setDialogState(() => saving = false);
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text(e.toString())),
                          );
                        }
                      }
                    },
              icon: const Icon(Icons.send_outlined, size: 17),
              label: Text(saving ? 'Sending...' : 'Submit Suggested Edit'),
            ),
          ],
        ),
      ),
    );
  }
}

// =========================================================
// TAB 2: CULTURE & COMPLIANCE HUB
// =========================================================
class CultureComplianceTab extends StatefulWidget {
  const CultureComplianceTab({super.key});

  @override
  State<CultureComplianceTab> createState() => _CultureComplianceTabState();
}

class _CultureComplianceTabState extends State<CultureComplianceTab> {
  final _svc = OnboardingService.instance;
  bool _anon = true;
  String _category = 'Workplace Respect & Conduct';
  final _concernCtrl = TextEditingController();
  String? _ticketCode;

  @override
  Widget build(BuildContext context) {
    final handbook = _svc.articles.firstWhere(
      (a) => a['id'] == 'kb-employee-handbook',
      orElse: () => OnboardingService.embeddedArticles[6],
    );
    final conduct = _svc.articles.firstWhere(
      (a) => a['id'] == 'kb-code-of-conduct',
      orElse: () => OnboardingService.embeddedArticles[7],
    );

    return ListView(
      padding: const EdgeInsets.all(18),
      children: [
        const Text(
          'Company Announcements',
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 8),
        ..._svc.announcements.map((a) => Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${a['category']} • ${a['locationScope']}',
                      style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF1363C6)),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      a['title'].toString(),
                      style: const TextStyle(
                          fontSize: 16, fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 6),
                    Text(a['body'].toString()),
                  ],
                ),
              ),
            )),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Employee Handbook',
                        style: TextStyle(
                            fontSize: 17, fontWeight: FontWeight.w800)),
                    Text(
                      'Updated: ${OnboardingService.formatKbDate(handbook)}',
                      style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF1363C6)),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(handbook['directAnswer'].toString()),
                if (_AskPrestonTabState.extractAttachments(handbook)
                    .isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: _AskPrestonTabState.extractAttachments(handbook)
                        .map((att) {
                      final fName = (att['fileName'] ?? 'file').toString();
                      final sizeLbl = (att['sizeLabel'] ?? '').toString();
                      return ActionChip(
                        avatar: const Icon(Icons.download_rounded,
                            size: 16, color: Color(0xFF1363C6)),
                        backgroundColor: const Color(0xFFF0F7FF),
                        label: Text(
                          sizeLbl.isNotEmpty
                              ? 'Download $fName ($sizeLbl)'
                              : 'Download $fName',
                          style: const TextStyle(
                              fontSize: 11.5, fontWeight: FontWeight.w600),
                        ),
                        onPressed: () async {
                          try {
                            final saved =
                                await _svc.saveAttachmentToDevice(att);
                            if (saved && context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                    content:
                                        Text('Downloaded "$fName" to device!')),
                              );
                            }
                          } catch (e) {
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text(e.toString())),
                              );
                            }
                          }
                        },
                      );
                    }).toList(),
                  ),
                ],
                const Divider(height: 24),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Code of Conduct',
                        style: TextStyle(
                            fontSize: 17, fontWeight: FontWeight.w800)),
                    Text(
                      'Updated: ${OnboardingService.formatKbDate(conduct)}',
                      style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF1363C6)),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(conduct['directAnswer'].toString()),
                if (_AskPrestonTabState.extractAttachments(conduct)
                    .isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: _AskPrestonTabState.extractAttachments(conduct)
                        .map((att) {
                      final fName = (att['fileName'] ?? 'file').toString();
                      final sizeLbl = (att['sizeLabel'] ?? '').toString();
                      return ActionChip(
                        avatar: const Icon(Icons.download_rounded,
                            size: 16, color: Color(0xFF1363C6)),
                        backgroundColor: const Color(0xFFF0F7FF),
                        label: Text(
                          sizeLbl.isNotEmpty
                              ? 'Download $fName ($sizeLbl)'
                              : 'Download $fName',
                          style: const TextStyle(
                              fontSize: 11.5, fontWeight: FontWeight.w600),
                        ),
                        onPressed: () async {
                          try {
                            final saved =
                                await _svc.saveAttachmentToDevice(att);
                            if (saved && context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                    content:
                                        Text('Downloaded "$fName" to device!')),
                              );
                            }
                          } catch (e) {
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text(e.toString())),
                              );
                            }
                          }
                        },
                      );
                    }).toList(),
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'Confidential Concern Reporting',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 4),
                const Text(
                  'Protected non-retaliation channel for safety, ethics, conduct, or pay concerns.',
                  style: TextStyle(fontSize: 13, color: Colors.black54),
                ),
                if (_ticketCode != null) ...[
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFDCFCE7),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      'Confidential Report Logged • Ticket: $_ticketCode',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ],
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Submit 100% Anonymously'),
                  value: _anon,
                  onChanged: (v) => setState(() => _anon = v),
                ),
                DropdownButtonFormField<String>(
                  isExpanded: true,
                  initialValue: _category,
                  decoration: const InputDecoration(
                    labelText: 'Category',
                    border: OutlineInputBorder(),
                  ),
                  items: const [
                    DropdownMenuItem(
                        value: 'Workplace Respect & Conduct',
                        child: Text(
                          'Workplace Respect & Conduct',
                          overflow: TextOverflow.ellipsis,
                        )),
                    DropdownMenuItem(
                        value: 'Payroll / Split-Deal Fairness',
                        child: Text(
                          'Payroll / Split-Deal Fairness',
                          overflow: TextOverflow.ellipsis,
                        )),
                    DropdownMenuItem(
                        value: 'Shop / Lot Safety Hazard',
                        child: Text(
                          'Shop / Lot Safety Hazard',
                          overflow: TextOverflow.ellipsis,
                        )),
                    DropdownMenuItem(
                        value: 'Disclosure / Privacy Compliance',
                        child: Text(
                          'Disclosure / Privacy Compliance',
                          overflow: TextOverflow.ellipsis,
                        )),
                  ],
                  onChanged: (v) => setState(() => _category = v ?? _category),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _concernCtrl,
                  maxLines: 3,
                  decoration: const InputDecoration(
                    labelText: 'Concern Details',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: () async {
                    if (_concernCtrl.text.trim().length < 10) return;
                    final code = await _svc.submitConcernReport(
                      isAnonymous: _anon,
                      category: _category,
                      description: _concernCtrl.text,
                    );
                    setState(() {
                      _ticketCode = code;
                      _concernCtrl.clear();
                    });
                  },
                  child: const Text('Submit Confidential Report'),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

// =========================================================
// TAB 3: SALES CONSULTANTS TRAINING MODULES
// =========================================================
class SalesConsultantsTab extends StatelessWidget {
  const SalesConsultantsTab({super.key});

  @override
  Widget build(BuildContext context) {
    final svc = OnboardingService.instance;
    return ListenableBuilder(
      listenable: svc,
      builder: (context, _) {
        return ListView(
          padding: const EdgeInsets.all(18),
          children: [
            const Text(
              'Sales Consultant Readiness Curriculum',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 4),
            const Text(
              'CRM training, product walk-arounds, 12-step deal shadowing, F&I referrals, CSI expectations & required call disclosures.',
              style: TextStyle(color: Colors.black54, fontSize: 13),
            ),
            const SizedBox(height: 14),
            ...OnboardingService.trainingModules.map((mod) {
              final id = mod['id'].toString();
              final done = svc.moduleProgress[id]?['completed'] == true;
              final fav = svc.isFavorited('module', id);
              final checklist = List<String>.from(mod['checklist'] as List);
              return Card(
                margin: const EdgeInsets.only(bottom: 12),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Chip(
                            label: Text(
                              done
                                  ? 'Certified'
                                  : 'Due Day ${mod['dueDay']} • ${mod['pillar']}',
                            ),
                            backgroundColor: done
                                ? const Color(0xFFDCFCE7)
                                : const Color(0xFFE0F2FE),
                          ),
                          IconButton(
                            icon: Icon(fav ? Icons.star : Icons.star_border,
                                color: fav ? Colors.amber.shade800 : null),
                            onPressed: () => svc.toggleFavorite(
                              itemType: 'module',
                              itemId: id,
                              title: mod['title'].toString(),
                              category: mod['pillar'].toString(),
                              summary: mod['summary'].toString(),
                            ),
                          ),
                        ],
                      ),
                      Text(
                        mod['title'].toString(),
                        style: const TextStyle(
                            fontSize: 16, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 6),
                      Text(mod['summary'].toString(),
                          style: const TextStyle(color: Colors.black87)),
                      const SizedBox(height: 10),
                      ...checklist.map((step) => Padding(
                            padding: const EdgeInsets.only(bottom: 4),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Icon(
                                  done
                                      ? Icons.check_circle
                                      : Icons.radio_button_unchecked,
                                  size: 18,
                                  color: done
                                      ? Colors.teal
                                      : Colors.blueGrey.shade400,
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                    child: Text(step,
                                        style: const TextStyle(fontSize: 13))),
                              ],
                            ),
                          )),
                      const SizedBox(height: 10),
                      Align(
                        alignment: Alignment.centerRight,
                        child: FilledButton.tonal(
                          onPressed: done
                              ? null
                              : () => svc.markModuleCompleted(id),
                          child: Text(
                              done ? 'Module Certified ✓' : 'Complete & Certify'),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }),
          ],
        );
      },
    );
  }
}

// =========================================================
// TAB 4: AI ROLE-PLAY SIMULATIONS & COACHING
// =========================================================
class RolePlayCoachTab extends StatefulWidget {
  const RolePlayCoachTab({super.key});

  @override
  State<RolePlayCoachTab> createState() => _RolePlayCoachTabState();
}

class _RolePlayCoachTabState extends State<RolePlayCoachTab> {
  final _svc = OnboardingService.instance;
  late Map<String, dynamic> _scenario;
  List<Map<String, dynamic>> _messages = [];
  Map<String, dynamic>? _evaluation;
  bool _completed = false;
  bool _sending = false;
  final _replyCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _selectScenario(OnboardingService.roleplayScenarios.first);
  }

  void _selectScenario(Map<String, dynamic> sc) {
    setState(() {
      _scenario = sc;
      _messages = [
        {'role': 'prospect', 'text': sc['openingProspectLine']},
      ];
      _evaluation = null;
      _completed = false;
    });
  }

  Future<void> _sendTurn({bool finish = false}) async {
    final text = _replyCtrl.text.trim();
    if (text.isEmpty && !finish) return;
    setState(() => _sending = true);
    try {
      final res = await _svc.sendRoleplayTurn(
        scenarioId: _scenario['id'].toString(),
        messages: _messages,
        userMessage: text,
        completeNow: finish,
      );
      _replyCtrl.clear();
      setState(() {
        _messages = List<Map<String, dynamic>>.from(res['messages'] as List);
        _completed = res['completed'] == true;
        _evaluation = res['evaluation'] != null
            ? Map<String, dynamic>.from(res['evaluation'] as Map)
            : null;
      });
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(18),
      children: [
        const Text(
          'AI Prospect Role-Play Simulator',
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: OnboardingService.roleplayScenarios.map((sc) {
            final selected = sc['id'] == _scenario['id'];
            return ChoiceChip(
              label: Text(sc['title'].toString().split(':').first),
              selected: selected,
              onSelected: (_) => _selectScenario(sc),
            );
          }).toList(),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  _scenario['title'].toString(),
                  style: const TextStyle(
                      fontWeight: FontWeight.w700, fontSize: 16),
                ),
                const SizedBox(height: 4),
                Text(
                  'Coach Tip: ${_scenario['rubricReminder']}',
                  style: const TextStyle(fontSize: 12, color: Colors.black54),
                ),
                const Divider(height: 22),
                ..._messages.map((m) {
                  final isUser = m['role'] == 'user';
                  return Align(
                    alignment:
                        isUser ? Alignment.centerRight : Alignment.centerLeft,
                    child: Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(12),
                      constraints: const BoxConstraints(maxWidth: 420),
                      decoration: BoxDecoration(
                        color: isUser
                            ? const Color(0xFF1363C6)
                            : const Color(0xFFF1F5F9),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        m['text'].toString(),
                        style: TextStyle(
                          color: isUser ? Colors.white : Colors.black87,
                        ),
                      ),
                    ),
                  );
                }),
                if (!_completed) ...[
                  const SizedBox(height: 8),
                  TextField(
                    controller: _replyCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      hintText:
                          'Type your response (remember recorded-line disclosure!)...',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      OutlinedButton(
                        onPressed:
                            _sending ? null : () => _sendTurn(finish: true),
                        child: const Text('Finish & Score'),
                      ),
                      FilledButton(
                        onPressed: _sending ? null : () => _sendTurn(),
                        child: const Text('Send Response'),
                      ),
                    ],
                  ),
                ],
                if (_evaluation != null) ...[
                  const Divider(height: 24),
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: _evaluation!['disclosurePassed'] == true
                          ? const Color(0xFFDCFCE7)
                          : const Color(0xFFFEF3C7),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Overall Score: ${_evaluation!['overallScore']}/100 • Opener: ${_evaluation!['openerScore']}/100 • ${_evaluation!['disclosurePassed'] == true ? 'Disclosure Compliant ✓' : 'Missed Call Disclosure ✕'}',
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 6),
                        Text(
                            'Manager Coaching Note: ${_evaluation!['managerCoachingNote']}'),
                        const SizedBox(height: 8),
                        TextButton(
                          onPressed: () => _selectScenario(_scenario),
                          child: const Text('Practice Again'),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}

// =========================================================
// TAB 5: DEDICATED FAVORITES PAGE
// =========================================================
class FavoritesTab extends StatelessWidget {
  const FavoritesTab({super.key});

  @override
  Widget build(BuildContext context) {
    final svc = OnboardingService.instance;
    return ListenableBuilder(
      listenable: svc,
      builder: (context, _) {
        if (svc.favorites.isEmpty) {
          return const Center(
            child: Padding(
              padding: EdgeInsets.all(28),
              child: Text(
                'No favorites saved yet. Tap the ★ Star icon on any Q&A answer, Knowledge Base SOP, or Sales Consultant module for instant access here.',
                textAlign: TextAlign.center,
              ),
            ),
          );
        }
        return ListView.builder(
          padding: const EdgeInsets.all(18),
          itemCount: svc.favorites.length,
          itemBuilder: (context, i) {
            final f = svc.favorites[i];
            final itemId = (f['itemId'] ?? '').toString();
            final liveArt = svc.articles.firstWhere(
              (a) => a['id'].toString() == itemId,
              orElse: () => <String, dynamic>{},
            );
            final favAtts = _AskPrestonTabState.extractAttachments(
              liveArt.isNotEmpty ? liveArt : f,
            );
            return Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: ListTile(
                title: Text(f['title'].toString(),
                    style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(f['summary'].toString(),
                        maxLines: 3, overflow: TextOverflow.ellipsis),
                    if (favAtts.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: favAtts.map((att) {
                          final fName = (att['fileName'] ?? 'file').toString();
                          final sizeLbl = (att['sizeLabel'] ?? '').toString();
                          return ActionChip(
                            avatar: const Icon(Icons.download_rounded,
                                size: 15, color: Color(0xFF1363C6)),
                            backgroundColor: const Color(0xFFF0F7FF),
                            label: Text(
                              sizeLbl.isNotEmpty
                                  ? 'Download $fName ($sizeLbl)'
                                  : 'Download $fName',
                              style: const TextStyle(
                                  fontSize: 11.5, fontWeight: FontWeight.w600),
                            ),
                            onPressed: () async {
                              try {
                                final saved =
                                    await svc.saveAttachmentToDevice(att);
                                if (saved && context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                        content: Text(
                                            'Downloaded "$fName" to device!')),
                                  );
                                }
                              } catch (e) {
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(content: Text(e.toString())),
                                  );
                                }
                              }
                            },
                          );
                        }).toList(),
                      ),
                    ],
                  ],
                ),
                trailing: IconButton(
                  icon: Icon(Icons.star, color: Colors.amber.shade800),
                  onPressed: () => svc.toggleFavorite(
                    itemType: f['itemType'].toString(),
                    itemId: f['itemId'].toString(),
                    title: f['title'].toString(),
                    category: f['category'].toString(),
                    summary: f['summary'].toString(),
                  ),
                ),
              ),
            );
          },
        );
      },
    );
  }
}

// =========================================================
// TAB 6: ACCOUNT, DEALER LOCATION, EMP # & VISIBLE CAREER PATH
// =========================================================
class AccountCareerTab extends StatefulWidget {
  const AccountCareerTab({super.key});

  @override
  State<AccountCareerTab> createState() => _AccountCareerTabState();
}

class _AccountCareerTabState extends State<AccountCareerTab> {
  final _svc = OnboardingService.instance;
  late TextEditingController _serverCtrl;

  @override
  void initState() {
    super.initState();
    _serverCtrl = TextEditingController(text: _svc.configuredServerUrl);
  }

  @override
  Widget build(BuildContext context) {
    final u = _svc.currentUser ?? {};
    final systems = Map<String, dynamic>.from(u['systemAccess'] as Map? ?? {});
    final stages =
        List<Map<String, dynamic>>.from(_svc.careerPath?['stages'] ?? []);

    return ListView(
      padding: const EdgeInsets.all(18),
      children: [
        Row(
          children: [
            Expanded(
              child: Card(
                color: const Color(0xFF121E2F),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('DEALER LOCATION',
                          style: TextStyle(
                              fontSize: 11,
                              color: Colors.white70,
                              fontWeight: FontWeight.w700)),
                      const SizedBox(height: 4),
                      Text(
                        (u['location'] ?? 'Preston Automotive Group').toString(),
                        style: const TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w800,
                            color: Colors.white),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Card(
                color: const Color(0xFF1363C6),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('EMPLOYEE NUMBER',
                          style: TextStyle(
                              fontSize: 11,
                              color: Colors.white70,
                              fontWeight: FontWeight.w700)),
                      const SizedBox(height: 4),
                      Text(
                        '#${u['employeeNumber'] ?? ''}',
                        style: const TextStyle(
                            fontSize: 20,
                            fontWeight: FontWeight.w800,
                            color: Colors.white),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${u['name']} • ${u['jobRole']}',
                    style: const TextStyle(
                        fontSize: 17, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                Text('Email: ${u['email']} • 2FA Phone: ${u['phone'] ?? 'Enabled'}'),
                Text('Assigned Mentor / Buddy: ${u['assignedMentorName'] ?? 'Assigned'}'),
                Text('Direct Supervisor: ${u['supervisorName'] ?? 'Store Manager'} • Start: ${u['startDate'] ?? ''}'),
                if (u['soldCarsBefore'] == true)
                  Text(
                      'Prior Auto Sales: Yes (${u['soldWhere']}) ${u['soldAtPrestonBefore'] == true ? '• Returning Preston Alumni' : ''}'),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Provisioned Dealership System Logins',
                    style:
                        TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                ...systems.entries.map((e) {
                  final val = Map<String, dynamic>.from(e.value as Map);
                  return ListTile(
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    title: Text(val['label'].toString(),
                        style: const TextStyle(fontWeight: FontWeight.w600)),
                    trailing: Chip(
                      label: Text((val['status'] ?? 'Provisioned').toString()),
                    ),
                  );
                }),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Visible Career Path & Progression Timeline',
                    style:
                        TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                ...stages.map((st) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          border: Border.all(color: Colors.black12),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Level ${st['level']}: ${st['role']} (${st['timeline']})',
                              style:
                                  const TextStyle(fontWeight: FontWeight.w700),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Compensation: ${st['compensationNote']}',
                              style: const TextStyle(
                                  fontSize: 12, color: Colors.teal),
                            ),
                          ],
                        ),
                      ),
                    )),
              ],
            ),
          ),
        ),
        if (!kIsWeb) ...[
          const SizedBox(height: 10),
          Card(
            color: const Color(0xFFF0F7FF),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: const BorderSide(color: Color(0xFF93C5FD)),
            ),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Row(
                    children: [
                      Icon(Icons.fingerprint, color: Color(0xFF1363C6), size: 24),
                      SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Biometric Sign-In (Fingerprint / Face)',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    _svc.isBiometricEnabledForCurrentUser
                        ? 'Enabled on this phone for ${u['name']}. You can sign in with 1 tap using Fingerprint or Face Unlock.'
                        : 'Link your phone\'s Fingerprint or Face Unlock to sign in without typing your password or 2FA code.',
                    style: const TextStyle(fontSize: 13, color: Colors.black87),
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 10,
                    runSpacing: 8,
                    children: [
                      FilledButton.icon(
                        onPressed: () async {
                          try {
                            await _svc.enableBiometricForCurrentUser(
                              verifyPrompt: true,
                            );
                            if (context.mounted) {
                              setState(() {});
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(
                                    'Fingerprint / Face Sign-In enabled for ${u['name']}!',
                                  ),
                                ),
                              );
                            }
                          } catch (e) {
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(
                                    e.toString().replaceFirst('Exception: ', ''),
                                  ),
                                ),
                              );
                            }
                          }
                        },
                        icon: const Icon(Icons.fingerprint, size: 18),
                        label: Text(
                          _svc.isBiometricEnabledForCurrentUser
                              ? 'Re-Verify Fingerprint / Face'
                              : 'Enable Fingerprint / Face',
                        ),
                      ),
                      if (_svc.isBiometricEnabledForCurrentUser)
                        OutlinedButton(
                          onPressed: () async {
                            await _svc.disableBiometricLogin();
                            if (context.mounted) {
                              setState(() {});
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text(
                                    'Fingerprint / Face Sign-In disabled on this phone.',
                                  ),
                                ),
                              );
                            }
                          },
                          child: const Text('Disable'),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Sync Server Connection (${_svc.isOnlineBackend ? 'Connected Live' : 'Standalone On-Device Mode'})',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _serverCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Optional Backend Server URL',
                    hintText: 'http://192.168.1.50:8080',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    OutlinedButton(
                      onPressed: () => _svc.logout(),
                      child: const Text('Sign Out'),
                    ),
                    FilledButton(
                      onPressed: () async {
                        await _svc.setCustomServerUrl(_serverCtrl.text);
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(_svc.isOnlineBackend
                                  ? 'Connected to live backend!'
                                  : 'Saved URL (using local fallback while unreachable)'),
                            ),
                          );
                        }
                      },
                      child: const Text('Save Server URL'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
