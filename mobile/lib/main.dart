import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'api_client.dart';

const _launcherChannel = MethodChannel('com.example.exam_app_mobile/launcher');

Future<void> openExternalUrl(BuildContext context, String url) async {
  try {
    await _launcherChannel.invokeMethod<bool>('openUrl', {'url': url});
  } catch (e) {
    if (!context.mounted) return;
    await Clipboard.setData(ClipboardData(text: url));
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Copied link to clipboard: $url')),
    );
  }
}

void main() {
  runApp(const ExamFlowMobileApp());
}

class ExamFlowMobileApp extends StatefulWidget {
  const ExamFlowMobileApp({super.key});

  @override
  State<ExamFlowMobileApp> createState() => _ExamFlowMobileAppState();
}

class _ExamFlowMobileAppState extends State<ExamFlowMobileApp> {
  final ExamApiClient _api = ExamApiClient();
  UserModel? _user;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'ExamFlow',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF4F46E5),
          primary: const Color(0xFF4F46E5),
          secondary: const Color(0xFF059669),
          surface: Colors.white,
        ),
        scaffoldBackgroundColor: const Color(0xFFF2F4FF),
        useMaterial3: true,
        appBarTheme: const AppBarTheme(
          backgroundColor: Color(0xFFF8F9FF),
          foregroundColor: Color(0xFF1E1B4B),
          elevation: 0,
          scrolledUnderElevation: 1,
        ),
        cardTheme: CardThemeData(
          color: Colors.white,
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20),
            side: const BorderSide(color: Color(0xFFE0E7FF)),
          ),
        ),
        inputDecorationTheme: InputDecorationTheme(
          filled: true,
          fillColor: Colors.white,
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(14),
            borderSide: const BorderSide(color: Color(0xFFE0E7FF)),
          ),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(14),
            borderSide: const BorderSide(color: Color(0xFFE0E7FF)),
          ),
        ),
        filledButtonTheme: FilledButtonThemeData(
          style: FilledButton.styleFrom(
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          ),
        ),
        outlinedButtonTheme: OutlinedButtonThemeData(
          style: OutlinedButton.styleFrom(
            backgroundColor: const Color(0xFFF5F7FF),
            side: const BorderSide(color: Color(0xFFE0E7FF)),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
        chipTheme: ChipThemeData(
          backgroundColor: const Color(0xFFF5F7FF),
          side: const BorderSide(color: Color(0xFFE0E7FF)),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
        ),
      ),
      home: _user == null
          ? AuthScreen(
              api: _api,
              onAuthenticated: (u) => setState(() => _user = u),
            )
          : ExamsHomeScreen(
              api: _api,
              user: _user!,
              onLogout: () {
                _api.token = null;
                setState(() => _user = null);
              },
            ),
    );
  }
}

class AuthScreen extends StatefulWidget {
  final ExamApiClient api;
  final ValueChanged<UserModel> onAuthenticated;

  const AuthScreen({super.key, required this.api, required this.onAuthenticated});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  bool _registerMode = false;
  String _role = 'student';
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _rollCtrl = TextEditingController();
  bool _busy = false;
  String? _error;

  void _editServerUrl() {
    final ctrl = TextEditingController(text: widget.api.baseUrl);
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Backend Server URL'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              controller: ctrl,
              decoration: const InputDecoration(
                labelText: 'API Base URL',
                hintText: 'http://192.168.1.26:4000',
              ),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                ActionChip(
                  label: const Text('Wi-Fi LAN (192.168.1.26)'),
                  onPressed: () => ctrl.text = 'http://192.168.1.26:4000',
                ),
                ActionChip(
                  label: const Text('Emulator (10.0.2.2)'),
                  onPressed: () => ctrl.text = 'http://10.0.2.2:4000',
                ),
              ],
            ),
            const SizedBox(height: 8),
            const Text(
              'Tap a preset above or enter your backend URL.',
              style: TextStyle(fontSize: 12, color: Colors.black54),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () {
              setState(() {
                widget.api.baseUrl = ctrl.text.trim().replaceAll(RegExp(r'/+$'), '');
              });
              Navigator.pop(ctx);
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = _registerMode
          ? await widget.api.register(
              name: _nameCtrl.text.trim(),
              email: _emailCtrl.text.trim(),
              password: _passCtrl.text,
              role: _role,
              rollNumber: _rollCtrl.text.trim(),
            )
          : await widget.api.login(_emailCtrl.text.trim(), _passCtrl.text);
      widget.onAuthenticated(res.user);
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _quickLogin(String email, String password) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await widget.api.login(email, password);
      widget.onAuthenticated(res.user);
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('ExamFlow'),
        actions: [
          IconButton(
            icon: const Icon(Icons.settings_ethernet),
            tooltip: 'Server URL',
            onPressed: _editServerUrl,
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const Text(
            'In-App MCQ Exams & OMR Evaluation',
            style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 12),
          SegmentedButton<bool>(
            segments: const [
              ButtonSegment(value: false, label: Text('Sign In'), icon: Icon(Icons.login)),
              ButtonSegment(value: true, label: Text('Register'), icon: Icon(Icons.person_add)),
            ],
            selected: {_registerMode},
            onSelectionChanged: (s) => setState(() => _registerMode = s.first),
          ),
          const SizedBox(height: 16),
          if (_error != null)
            Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.red.shade50,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: Colors.red.shade200),
              ),
              child: Text(_error!, style: TextStyle(color: Colors.red.shade900)),
            ),
          if (_registerMode) ...[
            TextField(
              controller: _nameCtrl,
              decoration: const InputDecoration(labelText: 'Full Name', border: OutlineInputBorder()),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _role,
              decoration: const InputDecoration(labelText: 'Role', border: OutlineInputBorder()),
              items: const [
                DropdownMenuItem(value: 'student', child: Text('Student (Take Exams)')),
                DropdownMenuItem(value: 'teacher', child: Text('Teacher (OMR, Scan, Analytics)')),
              ],
              onChanged: (v) => setState(() => _role = v ?? 'student'),
            ),
            if (_role == 'student') ...[
              const SizedBox(height: 12),
              TextField(
                controller: _rollCtrl,
                decoration: const InputDecoration(labelText: 'Roll Number', border: OutlineInputBorder()),
              ),
            ],
            const SizedBox(height: 12),
          ],
          TextField(
            controller: _emailCtrl,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(labelText: 'Email', border: OutlineInputBorder()),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _passCtrl,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Password', border: OutlineInputBorder()),
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _busy ? null : _submit,
            child: Text(_busy ? 'Please wait...' : (_registerMode ? 'Create Account' : 'Sign In')),
          ),
          const Divider(height: 32),
          const Text('Quick Demo Accounts:', style: TextStyle(color: Colors.black54)),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: _busy ? null : () => _quickLogin('teacher@examflow.local', 'teacher123'),
                  child: const Text('Demo Teacher'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton(
                  onPressed: _busy ? null : () => _quickLogin('student@examflow.local', 'student123'),
                  child: const Text('Demo Student'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          TextButton.icon(
            onPressed: _editServerUrl,
            icon: const Icon(Icons.dns_outlined, size: 16),
            label: Text('Server: ${widget.api.baseUrl}', style: const TextStyle(fontSize: 12)),
          ),
        ],
      ),
    );
  }
}

class ExamsHomeScreen extends StatefulWidget {
  final ExamApiClient api;
  final UserModel user;
  final VoidCallback onLogout;

  const ExamsHomeScreen({
    super.key,
    required this.api,
    required this.user,
    required this.onLogout,
  });

  @override
  State<ExamsHomeScreen> createState() => _ExamsHomeScreenState();
}

class _ExamsHomeScreenState extends State<ExamsHomeScreen> {
  int _tabIndex = 0;
  List<ExamModel> _exams = [];
  List<SubmissionModel> _submissions = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  Future<void> _loadData() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        widget.api.listExams(),
        widget.api.listSubmissions(),
      ]);
      if (!mounted) return;
      setState(() {
        _exams = results[0] as List<ExamModel>;
        _submissions = results[1] as List<SubmissionModel>;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _showOmrDialog(ExamModel exam) {
    final qCtrl = TextEditingController(text: '${exam.questions.length}');
    final titleCtrl = TextEditingController(text: exam.title);
    int optionsCount = exam.optionsCount;

    showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: const Text('Generate OMR Sheet PDF'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: titleCtrl,
                  decoration: const InputDecoration(labelText: 'Sheet Title'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: qCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'Question Count (1–100)'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<int>(
                  initialValue: optionsCount,
                  decoration: const InputDecoration(labelText: 'Options per Question'),
                  items: const [
                    DropdownMenuItem(value: 4, child: Text('4 Options (A–D)')),
                    DropdownMenuItem(value: 5, child: Text('5 Options (A–E)')),
                  ],
                  onChanged: (v) => setDialogState(() => optionsCount = v ?? 4),
                ),
                const SizedBox(height: 10),
                const Text(
                  'Includes 4 corner targets, Roll Number bubbles (0–9), and exam QR code.',
                  style: TextStyle(fontSize: 12, color: Colors.black54),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
            FilledButton.icon(
              icon: const Icon(Icons.picture_as_pdf),
              label: const Text('Open / Download PDF'),
              onPressed: () {
                final count = int.tryParse(qCtrl.text.trim()) ?? exam.questions.length;
                final url = widget.api.omrSheetUrl(
                  exam.id,
                  questionCount: count.clamp(1, 100),
                  optionsCount: optionsCount,
                  title: titleCtrl.text.trim(),
                );
                Navigator.pop(ctx);
                openExternalUrl(context, url);
              },
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openCreateExam() async {
    final created = await Navigator.push<ExamModel>(
      context,
      MaterialPageRoute<ExamModel>(builder: (_) => CreateExamScreen(api: widget.api)),
    );
    if (created != null) {
      await _loadData();
    }
  }

  @override
  Widget build(BuildContext context) {
    final isTeacher = widget.user.isTeacher;
    return Scaffold(
      appBar: AppBar(
        title: Text('ExamFlow • ${isTeacher ? "Teacher" : "Student"}'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: _loadData,
          ),
          IconButton(
            icon: const Icon(Icons.logout),
            tooltip: 'Sign Out',
            onPressed: widget.onLogout,
          ),
        ],
      ),
      floatingActionButton: (_tabIndex == 0 && isTeacher)
          ? FloatingActionButton.extended(
              onPressed: _openCreateExam,
              icon: const Icon(Icons.add),
              label: const Text('New Exam'),
            )
          : null,
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (i) => setState(() => _tabIndex = i),
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.assignment_outlined),
            selectedIcon: const Icon(Icons.assignment),
            label: 'Exams (${_exams.length})',
          ),
          NavigationDestination(
            icon: const Icon(Icons.bar_chart_outlined),
            selectedIcon: const Icon(Icons.bar_chart),
            label: isTeacher ? 'All Results (${_submissions.length})' : 'My Results (${_submissions.length})',
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error!, textAlign: TextAlign.center),
                        const SizedBox(height: 12),
                        FilledButton(onPressed: _loadData, child: const Text('Retry')),
                      ],
                    ),
                  ),
                )
              : _tabIndex == 0
                  ? _buildExamsList(isTeacher)
                  : _buildResultsList(),
    );
  }

  Widget _buildBentoHeader(bool isTeacher) {
    final avgPct = _submissions.isEmpty
        ? '—'
        : '${(_submissions.fold<double>(0, (acc, s) => acc + (s.maxScore > 0 ? (s.score / s.maxScore) * 100 : 0)) / _submissions.length).toStringAsFixed(1)}%';
    final pendingCount = _submissions.where((s) => s.status == 'pending_review').length;

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(
        children: [
          Expanded(
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Exams', style: TextStyle(fontSize: 12, color: Color(0xFF4F4675))),
                    const SizedBox(height: 2),
                    Text(
                      '${_exams.length}',
                      style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Color(0xFF1E1B4B)),
                    ),
                    Text(
                      '${_exams.where((e) => e.allowInApp).length} In-App ready',
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF4F46E5)),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isTeacher ? 'Graded • Avg' : 'My Avg Score',
                      style: const TextStyle(fontSize: 12, color: Color(0xFF4F4675)),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      avgPct,
                      style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Color(0xFF1E1B4B)),
                    ),
                    Text(
                      isTeacher ? '$pendingCount pending review' : '${_submissions.length} attempt(s)',
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF059669)),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildExamsList(bool isTeacher) {
    if (_exams.isEmpty) {
      return Center(
        child: Text(isTeacher
            ? 'No exams yet. Tap "New Exam" to create one.'
            : 'No exams available right now.'),
      );
    }
    return RefreshIndicator(
      onRefresh: _loadData,
      child: ListView.builder(
        padding: const EdgeInsets.fromLTRB(14, 14, 14, 88),
        itemCount: _exams.length + 1,
        itemBuilder: (context, idx) {
          if (idx == 0) return _buildBentoHeader(isTeacher);
          final exam = _exams[idx - 1];
          return Card(
            margin: const EdgeInsets.only(bottom: 12),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          exam.title,
                          style: Theme.of(context).textTheme.titleMedium?.copyWith(
                                fontWeight: FontWeight.bold,
                              ),
                        ),
                      ),
                      if (isTeacher)
                        IconButton(
                          icon: const Icon(Icons.delete_outline, color: Colors.redAccent),
                          tooltip: 'Delete exam',
                          onPressed: () async {
                            await widget.api.deleteExam(exam.id);
                            await _loadData();
                          },
                        ),
                    ],
                  ),
                  if (exam.description.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(exam.description),
                  ],
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      Chip(label: Text('${exam.questions.length} MCQs')),
                      Chip(label: Text('${exam.durationMinutes} min')),
                      if (isTeacher)
                        Chip(
                          label: Text(
                            exam.paperScanMode == 'BOTH' ? 'OMR + Custom' : exam.paperScanMode,
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      if (exam.allowInApp)
                        FilledButton.icon(
                          icon: const Icon(Icons.quiz),
                          label: const Text('Take In-App'),
                          onPressed: () async {
                            final takeExam = await widget.api.getExamForTaking(exam.id);
                            if (!context.mounted) return;
                            await Navigator.push(
                              context,
                              MaterialPageRoute<void>(
                                builder: (_) => TakeExamScreen(
                                  api: widget.api,
                                  exam: takeExam,
                                  user: widget.user,
                                ),
                              ),
                            );
                            _loadData();
                          },
                        ),
                      if (isTeacher) ...[
                        OutlinedButton.icon(
                          icon: const Icon(Icons.document_scanner),
                          label: const Text('Scan Paper'),
                          onPressed: () async {
                            await Navigator.push(
                              context,
                              MaterialPageRoute<void>(
                                builder: (_) => ScanPaperScreen(api: widget.api, exam: exam),
                              ),
                            );
                            _loadData();
                          },
                        ),
                        OutlinedButton.icon(
                          icon: const Icon(Icons.picture_as_pdf_outlined),
                          label: const Text('OMR Sheet'),
                          onPressed: () => _showOmrDialog(exam),
                        ),
                        OutlinedButton.icon(
                          icon: const Icon(Icons.analytics_outlined),
                          label: const Text('Analytics'),
                          onPressed: () {
                            Navigator.push(
                              context,
                              MaterialPageRoute<void>(
                                builder: (_) => AnalyticsScreen(api: widget.api, exam: exam),
                              ),
                            );
                          },
                        ),
                      ],
                    ],
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildResultsList() {
    if (_submissions.isEmpty) {
      return const Center(
        child: Text('No submissions yet. Take an exam or scan a paper sheet!'),
      );
    }
    return RefreshIndicator(
      onRefresh: _loadData,
      child: ListView.builder(
        padding: const EdgeInsets.all(14),
        itemCount: _submissions.length,
        itemBuilder: (context, idx) {
          final sub = _submissions[idx];
          final examTitle = _exams.where((e) => e.id == sub.examId).firstOrNull?.title ?? sub.examId;
          return Card(
            margin: const EdgeInsets.only(bottom: 10),
            child: ListTile(
              title: Text('${sub.studentName} (${sub.studentRoll.isEmpty ? "No Roll" : sub.studentRoll})'),
              subtitle: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(examTitle),
                  const SizedBox(height: 4),
                  Text(
                    '${sub.mode} • Score ${sub.score}/${sub.maxScore} • ✓${sub.correctCount} ✗${sub.wrongCount} —${sub.blankCount}',
                  ),
                ],
              ),
              trailing: Chip(
                label: Text(sub.status == 'finalized' ? 'Final' : 'Pending'),
                backgroundColor:
                    sub.status == 'finalized' ? Colors.green.shade50 : Colors.amber.shade50,
              ),
            ),
          );
        },
      ),
    );
  }
}

class AnalyticsScreen extends StatefulWidget {
  final ExamApiClient api;
  final ExamModel exam;

  const AnalyticsScreen({super.key, required this.api, required this.exam});

  @override
  State<AnalyticsScreen> createState() => _AnalyticsScreenState();
}

class _AnalyticsScreenState extends State<AnalyticsScreen> {
  ExamAnalyticsModel? _analytics;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.api.getAnalytics(widget.exam.id);
      if (mounted) setState(() => _analytics = res);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Exam Analytics'),
        actions: [
          IconButton(
            icon: const Icon(Icons.download),
            tooltip: 'Export CSV Gradebook',
            onPressed: () => openExternalUrl(context, widget.api.exportCsvUrl(widget.exam.id)),
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!))
              : _analytics == null
                  ? const SizedBox.shrink()
                  : ListView(
                      padding: const EdgeInsets.all(14),
                      children: [
                        Text(
                          _analytics!.examTitle,
                          style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 12),
                        Row(
                          children: [
                            Expanded(
                              child: Card(
                                child: Padding(
                                  padding: const EdgeInsets.all(12),
                                  child: Column(
                                    children: [
                                      const Text('Submissions', style: TextStyle(color: Colors.black54)),
                                      Text(
                                        '${_analytics!.totalSubmissions}',
                                        style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                            Expanded(
                              child: Card(
                                child: Padding(
                                  padding: const EdgeInsets.all(12),
                                  child: Column(
                                    children: [
                                      const Text('Avg Score', style: TextStyle(color: Colors.black54)),
                                      Text(
                                        '${_analytics!.averageScore} (${_analytics!.averagePercent}%)',
                                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        FilledButton.icon(
                          icon: const Icon(Icons.table_view),
                          label: const Text('Export CSV Gradebook'),
                          onPressed: () => openExternalUrl(context, widget.api.exportCsvUrl(widget.exam.id)),
                        ),
                        const SizedBox(height: 14),
                        const Text('Per-Question Accuracy', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                        const SizedBox(height: 8),
                        ..._analytics!.questionStats.map((q) {
                          return Card(
                            margin: const EdgeInsets.only(bottom: 8),
                            child: Padding(
                              padding: const EdgeInsets.all(12),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Expanded(
                                        child: Text('Q${q.questionNumber}. ${q.prompt} (Key: ${q.correctOption})'),
                                      ),
                                      Text(
                                        '${q.accuracyPercent}%',
                                        style: const TextStyle(fontWeight: FontWeight.bold),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 6),
                                  LinearProgressIndicator(value: (q.accuracyPercent / 100).clamp(0.0, 1.0)),
                                  const SizedBox(height: 6),
                                  Text(
                                    '✓${q.correctCount}  ✗${q.wrongCount}  —${q.blankCount}  •  ${q.optionCounts.entries.map((e) => "${e.key}:${e.value}").join(" ")}',
                                    style: const TextStyle(fontSize: 12, color: Colors.black54),
                                  ),
                                ],
                              ),
                            ),
                          );
                        }),
                      ],
                    ),
    );
  }
}

class CreateExamScreen extends StatefulWidget {
  final ExamApiClient api;

  const CreateExamScreen({super.key, required this.api});

  @override
  State<CreateExamScreen> createState() => _CreateExamScreenState();
}

class _CreateExamScreenState extends State<CreateExamScreen> {
  static const _letters = ['A', 'B', 'C', 'D', 'E'];
  final _titleCtrl = TextEditingController();
  final _descCtrl = TextEditingController();
  final _durationCtrl = TextEditingController(text: '30');
  final _posCtrl = TextEditingController(text: '1');
  final _negCtrl = TextEditingController(text: '0');
  final _quickCountCtrl = TextEditingController(text: '10');

  int _optionsCount = 4;
  String _paperScanMode = 'BOTH';
  bool _allowInApp = true;
  XFile? _paperFile;
  String? _importedPaperPath;
  bool _parsingPdf = false;
  String? _pdfNotice;
  List<String> _pdfWarnings = [];
  bool _saving = false;

  late List<ExamQuestion> _questions;

  @override
  void initState() {
    super.initState();
    _questions = List.generate(5, (i) => _blankQ(i + 1, _optionsCount));
  }

  ExamQuestion _blankQ(int num, int optsCount) => ExamQuestion(
        number: num,
        prompt: 'Question $num',
        options: List.generate(optsCount, (i) => 'Option ${_letters[i]}'),
        correctOption: 'A',
      );

  void _generateKeyRows() {
    final count = (int.tryParse(_quickCountCtrl.text.trim()) ?? 10).clamp(1, 100);
    setState(() {
      _questions = List.generate(count, (i) => _blankQ(i + 1, _optionsCount));
    });
  }

  Future<void> _pickPaperFile() async {
    final picker = ImagePicker();
    final file = await picker.pickImage(source: ImageSource.gallery);
    if (file != null) setState(() => _paperFile = file);
  }

  Future<void> _importFromPdf() async {
    setState(() {
      _parsingPdf = true;
      _pdfNotice = null;
      _pdfWarnings = [];
    });
    try {
      final path = await _launcherChannel.invokeMethod<String>('pickPdf');
      if (path == null || path.isEmpty) {
        if (mounted) setState(() => _parsingPdf = false);
        return;
      }
      final parsed = await widget.api.parseExamPdf(File(path));
      if (!mounted) return;
      setState(() {
        if (_titleCtrl.text.trim().isEmpty && parsed.titleSuggestion.isNotEmpty) {
          _titleCtrl.text = parsed.titleSuggestion;
        }
        _optionsCount = parsed.optionsCount;
        if (parsed.questions.isNotEmpty) {
          _questions = parsed.questions;
        }
        _importedPaperPath = parsed.questionPaperPath;
        _paperFile = null;
        _pdfWarnings = parsed.warnings;
        _pdfNotice =
            'Imported ${parsed.questions.length} question(s) from ${parsed.totalPages} page(s). Review below before saving.';
      });
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _parsingPdf = false);
    }
  }

  Future<void> _save() async {
    if (_titleCtrl.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Exam title is required')),
      );
      return;
    }
    setState(() => _saving = true);
    try {
      final created = await widget.api.createExam(
        title: _titleCtrl.text.trim(),
        description: _descCtrl.text.trim(),
        durationMinutes: int.tryParse(_durationCtrl.text.trim()) ?? 30,
        positiveMark: double.tryParse(_posCtrl.text.trim()) ?? 1.0,
        negativeMark: double.tryParse(_negCtrl.text.trim()) ?? 0.0,
        optionsCount: _optionsCount,
        paperScanMode: _paperScanMode,
        allowInApp: _allowInApp,
        questionPaperPath: _importedPaperPath,
        questions: _questions,
      );
      if (_paperFile != null) {
        await widget.api.uploadQuestionPaper(created.id, _paperFile!);
      }
      if (!mounted) return;
      Navigator.pop(context, created);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final validLetters = _letters.take(_optionsCount).toList();
    return Scaffold(
      appBar: AppBar(title: const Text('Create Exam & Paper Setup')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            color: Colors.indigo.shade50,
            margin: const EdgeInsets.only(bottom: 14),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Import Questions & Answer Key from PDF',
                    style: TextStyle(fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 4),
                  const Text(
                    'Upload an MCQ PDF (with inline answers or an Answer Key section) to auto-fill questions.',
                    style: TextStyle(fontSize: 12),
                  ),
                  const SizedBox(height: 8),
                  FilledButton.icon(
                    onPressed: _parsingPdf ? null : _importFromPdf,
                    icon: const Icon(Icons.picture_as_pdf),
                    label: Text(_parsingPdf ? 'Parsing PDF...' : 'Choose PDF & Import'),
                  ),
                ],
              ),
            ),
          ),
          if (_pdfNotice != null)
            Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.green.shade50,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: Colors.green.shade300),
              ),
              child: Text(_pdfNotice!),
            ),
          for (final w in _pdfWarnings)
            Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.amber.shade50,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: Colors.amber.shade300),
              ),
              child: Text(w),
            ),
          TextField(
            controller: _titleCtrl,
            decoration: const InputDecoration(
              labelText: 'Exam Title',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _descCtrl,
            decoration: const InputDecoration(
              labelText: 'Description (optional)',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            initialValue: _paperScanMode,
            decoration: const InputDecoration(
              labelText: 'Paper Evaluation Mode',
              border: OutlineInputBorder(),
            ),
            items: const [
              DropdownMenuItem(value: 'BOTH', child: Text('Both (Standard OMR + Custom Paper)')),
              DropdownMenuItem(value: 'STANDARD_OMR', child: Text('Standard OMR Sheet Only')),
              DropdownMenuItem(value: 'CUSTOM_PAPER', child: Text('Custom Printed Paper Only')),
            ],
            onChanged: (v) => setState(() => _paperScanMode = v ?? 'BOTH'),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: DropdownButtonFormField<int>(
                  initialValue: _optionsCount,
                  decoration: const InputDecoration(
                    labelText: 'Options',
                    border: OutlineInputBorder(),
                  ),
                  items: const [
                    DropdownMenuItem(value: 4, child: Text('4 (A–D)')),
                    DropdownMenuItem(value: 5, child: Text('5 (A–E)')),
                  ],
                  onChanged: (v) {
                    final next = v ?? 4;
                    setState(() {
                      _optionsCount = next;
                      _questions = _questions
                          .map((q) => ExamQuestion(
                                number: q.number,
                                prompt: q.prompt,
                                options: List.generate(
                                  next,
                                  (i) => i < q.options.length ? q.options[i] : 'Option ${_letters[i]}',
                                ),
                                correctOption: _letters.take(next).contains(q.correctOption)
                                    ? q.correctOption
                                    : 'A',
                              ))
                          .toList();
                    });
                  },
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _durationCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Duration (min)',
                    border: OutlineInputBorder(),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _posCtrl,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(
                    labelText: '+ Marks',
                    border: OutlineInputBorder(),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _negCtrl,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(
                    labelText: '- Negative Mark',
                    border: OutlineInputBorder(),
                  ),
                ),
              ),
            ],
          ),
          SwitchListTile(
            title: const Text('Allow In-App Exam Taking'),
            value: _allowInApp,
            onChanged: (v) => setState(() => _allowInApp = v),
          ),
          OutlinedButton.icon(
            icon: const Icon(Icons.upload_file),
            label: Text(_paperFile == null
                ? 'Attach Printed Question Paper Image (optional)'
                : 'Attached: ${_paperFile!.name}'),
            onPressed: _pickPaperFile,
          ),
          const Divider(height: 28),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _quickCountCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Quick Question Count',
                    border: OutlineInputBorder(),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              OutlinedButton(
                onPressed: _generateKeyRows,
                child: const Text('Generate Key'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          ...List.generate(_questions.length, (idx) {
            final q = _questions[idx];
            return Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text('Q${q.number}', style: const TextStyle(fontWeight: FontWeight.bold)),
                        const Spacer(),
                        DropdownButton<String>(
                          value: q.correctOption ?? 'A',
                          items: validLetters
                              .map((l) => DropdownMenuItem(value: l, child: Text('Key: $l')))
                              .toList(),
                          onChanged: (v) {
                            setState(() {
                              _questions[idx] = ExamQuestion(
                                number: q.number,
                                prompt: q.prompt,
                                options: q.options,
                                correctOption: v ?? 'A',
                              );
                            });
                          },
                        ),
                      ],
                    ),
                    TextFormField(
                      initialValue: q.prompt,
                      decoration: const InputDecoration(labelText: 'Question Prompt'),
                      onChanged: (val) {
                        _questions[idx] = ExamQuestion(
                          number: q.number,
                          prompt: val,
                          options: q.options,
                          correctOption: q.correctOption,
                        );
                      },
                    ),
                  ],
                ),
              ),
            );
          }),
          const SizedBox(height: 14),
          FilledButton(
            onPressed: _saving ? null : _save,
            child: Text(_saving ? 'Creating...' : 'Create Exam'),
          ),
        ],
      ),
    );
  }
}

class TakeExamScreen extends StatefulWidget {
  final ExamApiClient api;
  final ExamModel exam;
  final UserModel user;

  const TakeExamScreen({
    super.key,
    required this.api,
    required this.exam,
    required this.user,
  });

  @override
  State<TakeExamScreen> createState() => _TakeExamScreenState();
}

class _TakeExamScreenState extends State<TakeExamScreen> {
  static const _letters = ['A', 'B', 'C', 'D', 'E'];
  late final TextEditingController _nameCtrl;
  late final TextEditingController _rollCtrl;
  final Map<String, String?> _answers = {};
  final Set<int> _flagged = {};
  bool _started = false;
  bool _submitting = false;
  int _index = 0;
  int _secondsLeft = 0;
  Timer? _timer;
  SubmissionModel? _result;

  @override
  void initState() {
    super.initState();
    _nameCtrl = TextEditingController(text: widget.user.name);
    _rollCtrl = TextEditingController(text: widget.user.rollNumber);
    _secondsLeft = widget.exam.durationMinutes * 60;
  }

  @override
  void dispose() {
    _timer?.cancel();
    _nameCtrl.dispose();
    _rollCtrl.dispose();
    super.dispose();
  }

  void _startExam() {
    setState(() => _started = true);
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      if (_secondsLeft <= 1) {
        t.cancel();
        _submit();
      } else {
        setState(() => _secondsLeft--);
      }
    });
  }

  Future<void> _submit() async {
    if (_submitting || _result != null) return;
    _timer?.cancel();
    setState(() => _submitting = true);
    try {
      final sub = await widget.api.submitInApp(
        examId: widget.exam.id,
        studentName: _nameCtrl.text.trim().isEmpty ? widget.user.name : _nameCtrl.text.trim(),
        studentRoll: _rollCtrl.text.trim(),
        answers: _answers,
      );
      if (!mounted) return;
      setState(() => _result = sub);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  void _openPalette() {
    showModalBottomSheet<void>(
      context: context,
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Question Palette', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: List.generate(widget.exam.questions.length, (idx) {
                final q = widget.exam.questions[idx];
                final answered = _answers['${q.number}'] != null;
                final isFlagged = _flagged.contains(q.number);
                return ActionChip(
                  label: Text('${q.number}'),
                  backgroundColor: answered
                      ? Colors.indigo.shade100
                      : isFlagged
                          ? Colors.amber.shade100
                          : null,
                  onPressed: () {
                    setState(() => _index = idx);
                    Navigator.pop(ctx);
                  },
                );
              }),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (_result != null) {
      final r = _result!;
      return Scaffold(
        appBar: AppBar(title: const Text('Exam Result')),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.check_circle, color: Colors.green, size: 64),
                const SizedBox(height: 12),
                Text('Score: ${r.score} / ${r.maxScore}',
                    style: Theme.of(context).textTheme.headlineMedium),
                const SizedBox(height: 8),
                Text('Correct: ${r.correctCount}  •  Wrong: ${r.wrongCount}  •  Blank: ${r.blankCount}'),
                const SizedBox(height: 20),
                FilledButton(onPressed: () => Navigator.pop(context), child: const Text('Done')),
              ],
            ),
          ),
        ),
      );
    }

    if (!_started) {
      return Scaffold(
        appBar: AppBar(title: Text(widget.exam.title)),
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                '${widget.exam.questions.length} MCQs • ${widget.exam.durationMinutes} Minutes • +${widget.exam.positiveMark} / -${widget.exam.negativeMark}',
                style: const TextStyle(color: Colors.black54),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _nameCtrl,
                decoration: const InputDecoration(labelText: 'Student Name', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _rollCtrl,
                decoration: const InputDecoration(labelText: 'Roll / ID Number', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 20),
              FilledButton(
                onPressed: _startExam,
                child: const Text('Start Exam'),
              ),
            ],
          ),
        ),
      );
    }

    final q = widget.exam.questions[_index];
    final selected = _answers['${q.number}'];
    final mins = _secondsLeft ~/ 60;
    final secs = (_secondsLeft % 60).toString().padLeft(2, '0');

    return Scaffold(
      appBar: AppBar(
        title: Text('Q${q.number}/${widget.exam.questions.length}  •  $mins:$secs'),
        actions: [
          IconButton(
            icon: const Icon(Icons.grid_view),
            tooltip: 'Question Palette',
            onPressed: _openPalette,
          ),
        ],
      ),
      body: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(q.prompt, style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 16),
            ...List.generate(q.options.length, (i) {
              final letter = _letters[i];
              final isSelected = selected == letter;
              return Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    backgroundColor: isSelected ? Colors.indigo.shade50 : null,
                    side: BorderSide(color: isSelected ? Colors.indigo : Colors.grey.shade400),
                    padding: const EdgeInsets.all(14),
                    alignment: Alignment.centerLeft,
                  ),
                  onPressed: () {
                    setState(() {
                      _answers['${q.number}'] = isSelected ? null : letter;
                    });
                  },
                  child: Text('$letter. ${q.options[i]}'),
                ),
              );
            }),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                icon: Icon(
                  _flagged.contains(q.number) ? Icons.flag : Icons.outlined_flag,
                  color: Colors.amber.shade800,
                ),
                label: Text(_flagged.contains(q.number) ? 'Flagged for Review' : 'Mark for Review'),
                onPressed: () {
                  setState(() {
                    if (_flagged.contains(q.number)) {
                      _flagged.remove(q.number);
                    } else {
                      _flagged.add(q.number);
                    }
                  });
                },
              ),
            ),
            const Spacer(),
            Row(
              children: [
                if (_index > 0)
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => setState(() => _index--),
                      child: const Text('Previous'),
                    ),
                  ),
                if (_index > 0) const SizedBox(width: 10),
                Expanded(
                  child: _index < widget.exam.questions.length - 1
                      ? FilledButton(
                          onPressed: () => setState(() => _index++),
                          child: const Text('Next'),
                        )
                      : FilledButton(
                          onPressed: _submitting ? null : _submit,
                          child: Text(_submitting ? 'Submitting...' : 'Submit'),
                        ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class ScanPaperScreen extends StatefulWidget {
  final ExamApiClient api;
  final ExamModel exam;

  const ScanPaperScreen({super.key, required this.api, required this.exam});

  @override
  State<ScanPaperScreen> createState() => _ScanPaperScreenState();
}

class _ScanPaperScreenState extends State<ScanPaperScreen> {
  static const _letters = ['A', 'B', 'C', 'D', 'E'];
  final _picker = ImagePicker();
  final _nameCtrl = TextEditingController();
  final _rollCtrl = TextEditingController();
  late String _scanMode;
  bool _batchMode = false;
  List<XFile> _pickedFiles = [];
  bool _busy = false;
  SubmissionModel? _draft;
  late final _draftNameCtrl = TextEditingController();
  late final _draftRollCtrl = TextEditingController();
  bool _needsReview = false;
  Map<String, String?> _editableAnswers = {};
  SubmissionModel? _finalized;
  List<BatchScanItem>? _batchResults;

  @override
  void initState() {
    super.initState();
    _scanMode = widget.exam.paperScanMode == 'CUSTOM_PAPER' ? 'CUSTOM_PAPER' : 'STANDARD_OMR';
  }

  Future<void> _captureCamera() async {
    final file = await _picker.pickImage(source: ImageSource.camera, imageQuality: 92);
    if (file != null) {
      setState(() => _pickedFiles = [..._pickedFiles, file]);
    }
  }

  Future<void> _pickGallery() async {
    final files = await _picker.pickMultiImage(imageQuality: 92);
    if (files.isNotEmpty) {
      setState(() => _pickedFiles = files);
    }
  }

  void _openDraft(SubmissionModel sub, bool needsReview) {
    _draftNameCtrl.text = sub.studentName;
    _draftRollCtrl.text = sub.studentRoll;
    setState(() {
      _draft = sub;
      _needsReview = needsReview;
      _editableAnswers = Map<String, String?>.from(sub.answers);
    });
  }

  Future<void> _evaluate() async {
    if (_pickedFiles.isEmpty) return;
    setState(() => _busy = true);
    try {
      if (_batchMode && _scanMode == 'STANDARD_OMR') {
        final items = await widget.api.scanBatch(
          examId: widget.exam.id,
          files: _pickedFiles,
        );
        setState(() => _batchResults = items);
      } else {
        final res = await widget.api.scanPaper(
          examId: widget.exam.id,
          studentName: _nameCtrl.text.trim(),
          studentRoll: _rollCtrl.text.trim(),
          scanMode: _scanMode,
          files: _pickedFiles,
        );
        _openDraft(res.submission, res.needsReview);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirm() async {
    if (_draft == null) return;
    setState(() => _busy = true);
    try {
      final res = await widget.api.confirmSubmission(
        _draft!.id,
        answers: _editableAnswers,
        studentName: _draftNameCtrl.text.trim(),
        studentRoll: _draftRollCtrl.text.trim(),
      );
      if (_batchResults != null) {
        setState(() {
          for (final item in _batchResults!) {
            if (item.submission?.id == res.id) {
              item.submission = res;
              item.needsReview = false;
            }
          }
          _draft = null;
        });
      } else {
        setState(() => _finalized = res);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirmAllCleanBatch() async {
    if (_batchResults == null) return;
    setState(() => _busy = true);
    try {
      for (final item in _batchResults!) {
        if (item.ok &&
            item.submission != null &&
            item.submission!.status != 'finalized' &&
            !item.needsReview) {
          final fin = await widget.api.confirmSubmission(
            item.submission!.id,
            answers: item.submission!.answers,
          );
          item.submission = fin;
        }
      }
      setState(() {});
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_finalized != null) {
      final f = _finalized!;
      return Scaffold(
        appBar: AppBar(title: const Text('Paper Grade Finalized')),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.verified, color: Colors.green, size: 64),
                const SizedBox(height: 12),
                Text('${f.studentName} (${f.studentRoll.isEmpty ? "No Roll" : f.studentRoll})'),
                const SizedBox(height: 8),
                Text('Score: ${f.score} / ${f.maxScore}',
                    style: Theme.of(context).textTheme.headlineMedium),
                const SizedBox(height: 8),
                Text('Correct: ${f.correctCount}  •  Wrong: ${f.wrongCount}  •  Blank: ${f.blankCount}'),
                const SizedBox(height: 20),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    OutlinedButton(
                      onPressed: () {
                        setState(() {
                          _finalized = null;
                          _draft = null;
                          _pickedFiles = [];
                          _nameCtrl.clear();
                          _rollCtrl.clear();
                        });
                      },
                      child: const Text('Scan Another'),
                    ),
                    const SizedBox(width: 12),
                    FilledButton(onPressed: () => Navigator.pop(context), child: const Text('Done')),
                  ],
                ),
              ],
            ),
          ),
        ),
      );
    }

    if (_draft != null) {
      final opts = _letters.take(widget.exam.optionsCount).toList();
      final imgPath = _draft!.annotatedImagePath;
      return Scaffold(
        appBar: AppBar(
          title: const Text('Verify Detected Answers'),
          actions: [
            TextButton(
              onPressed: _busy ? null : _confirm,
              child: const Text('Confirm'),
            ),
          ],
        ),
        body: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            if (_needsReview)
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.amber.shade50,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: Colors.amber.shade300),
                ),
                child: const Text(
                  'Some items are flagged (ambiguous or low confidence). Review and adjust below before finalizing.',
                ),
              ),
            if (imgPath != null)
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: Image.network('${widget.api.baseUrl}$imgPath'),
              ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _draftNameCtrl,
                    decoration: const InputDecoration(labelText: 'Student Name', border: OutlineInputBorder()),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: _draftRollCtrl,
                    decoration: const InputDecoration(labelText: 'Roll Number', border: OutlineInputBorder()),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            ..._draft!.detections.map((det) {
              final cur = _editableAnswers['${det.questionNumber}'];
              final flagged = det.status == 'ambiguous' || det.status == 'low_confidence';
              return Card(
                color: flagged ? Colors.amber.shade50 : null,
                child: ListTile(
                  title: Text('Q${det.questionNumber} • ${det.status} (${(det.confidence * 100).round()}%)'),
                  subtitle: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (det.note != null && det.note!.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Text(det.note!, style: const TextStyle(fontSize: 12)),
                        ),
                      Wrap(
                        spacing: 6,
                        children: [
                          ...opts.map(
                            (o) => ChoiceChip(
                              label: Text(o),
                              selected: cur == o,
                              onSelected: (_) =>
                                  setState(() => _editableAnswers['${det.questionNumber}'] = o),
                            ),
                          ),
                          ChoiceChip(
                            label: const Text('—'),
                            selected: cur == null,
                            onSelected: (_) =>
                                setState(() => _editableAnswers['${det.questionNumber}'] = null),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              );
            }),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: _busy ? null : _confirm,
              child: Text(_busy ? 'Saving...' : 'Confirm & Finalize Grade'),
            ),
          ],
        ),
      );
    }

    if (_batchResults != null) {
      return Scaffold(
        appBar: AppBar(
          title: Text('Batch Results (${_batchResults!.length})'),
          actions: [
            TextButton(
              onPressed: _busy ? null : _confirmAllCleanBatch,
              child: const Text('Confirm Clean'),
            ),
          ],
        ),
        body: ListView.builder(
          padding: const EdgeInsets.all(14),
          itemCount: _batchResults!.length,
          itemBuilder: (ctx, i) {
            final item = _batchResults![i];
            final sub = item.submission;
            return Card(
              color: (item.needsReview || !item.ok) ? Colors.amber.shade50 : null,
              child: ListTile(
                title: Text(item.filename),
                subtitle: item.ok && sub != null
                    ? Text(
                        'Roll: ${sub.studentRoll.isEmpty ? "Not shaded" : sub.studentRoll} • Score ${sub.score}/${sub.maxScore} • ${sub.status}',
                      )
                    : Text(item.error ?? 'Failed', style: const TextStyle(color: Colors.red)),
                trailing: item.ok && sub != null
                    ? FilledButton(
                        onPressed: () => _openDraft(sub, item.needsReview),
                        child: Text(sub.status == 'finalized' ? 'Edit' : 'Review'),
                      )
                    : null,
              ),
            );
          },
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Scan Paper Answer Sheet')),
      body: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          if (widget.exam.paperScanMode == 'BOTH')
            DropdownButtonFormField<String>(
              initialValue: _scanMode,
              decoration: const InputDecoration(
                labelText: 'Paper Evaluation Mode',
                border: OutlineInputBorder(),
              ),
              items: const [
                DropdownMenuItem(value: 'STANDARD_OMR', child: Text('Standard OMR Bubble Sheet')),
                DropdownMenuItem(value: 'CUSTOM_PAPER', child: Text('Custom Printed Paper')),
              ],
              onChanged: (v) {
                setState(() {
                  _scanMode = v ?? 'STANDARD_OMR';
                  if (_scanMode == 'CUSTOM_PAPER') _batchMode = false;
                });
              },
            ),
          if (_scanMode == 'STANDARD_OMR')
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Batch Scan Multiple OMR Sheets'),
              subtitle: const Text('Auto-reads 4-digit Roll Number bubbles per sheet'),
              value: _batchMode,
              onChanged: (v) => setState(() {
                _batchMode = v;
                _pickedFiles = [];
              }),
            ),
          if (!_batchMode) ...[
            const SizedBox(height: 8),
            TextField(
              controller: _nameCtrl,
              decoration: const InputDecoration(
                labelText: 'Student Name (optional if Roll shaded)',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _rollCtrl,
              decoration: const InputDecoration(
                labelText: 'Roll / ID (auto-detected from OMR bubbles)',
                border: OutlineInputBorder(),
              ),
            ),
          ],
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: Colors.indigo.shade50,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: Colors.indigo.shade200),
            ),
            child: const Text(
              'Camera Tip: Place the sheet on a flat surface in even lighting and keep all 4 black corner squares visible in frame.',
              style: TextStyle(fontSize: 12),
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  icon: const Icon(Icons.camera_alt),
                  label: Text(_batchMode ? 'Add Photo (${_pickedFiles.length})' : 'Camera'),
                  onPressed: _captureCamera,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  icon: const Icon(Icons.photo_library),
                  label: const Text('Gallery'),
                  onPressed: _pickGallery,
                ),
              ),
            ],
          ),
          if (_pickedFiles.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text('Selected ${_pickedFiles.length} image(s)'),
          ],
          const SizedBox(height: 20),
          FilledButton(
            onPressed: (_busy || _pickedFiles.isEmpty) ? null : _evaluate,
            child: Text(_busy
                ? 'Evaluating...'
                : (_batchMode ? 'Evaluate Batch (${_pickedFiles.length})' : 'Evaluate Paper')),
          ),
        ],
      ),
    );
  }
}
