import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';

class UserModel {
  final String id;
  final String name;
  final String email;
  final String rollNumber;
  final String role; // 'teacher' | 'student'

  UserModel({
    required this.id,
    required this.name,
    required this.email,
    required this.rollNumber,
    required this.role,
  });

  bool get isTeacher => role == 'teacher';

  factory UserModel.fromJson(Map<String, dynamic> json) {
    return UserModel(
      id: json['id'] as String,
      name: json['name'] as String? ?? '',
      email: json['email'] as String? ?? '',
      rollNumber: json['rollNumber'] as String? ?? '',
      role: json['role'] as String? ?? 'student',
    );
  }
}

class AuthResult {
  final String token;
  final UserModel user;

  AuthResult({required this.token, required this.user});
}

class ExamQuestion {
  final int number;
  final String prompt;
  final List<String> options;
  final String? correctOption;

  ExamQuestion({
    required this.number,
    required this.prompt,
    required this.options,
    this.correctOption,
  });

  factory ExamQuestion.fromJson(Map<String, dynamic> json) {
    return ExamQuestion(
      number: (json['number'] as num).toInt(),
      prompt: json['prompt'] as String? ?? '',
      options: (json['options'] as List<dynamic>? ?? []).map((e) => e.toString()).toList(),
      correctOption: json['correctOption'] as String?,
    );
  }

  Map<String, dynamic> toJson() => {
        'number': number,
        'prompt': prompt,
        'options': options,
        if (correctOption != null) 'correctOption': correctOption,
      };
}

class ExamModel {
  final String id;
  final String title;
  final String description;
  final int durationMinutes;
  final double positiveMark;
  final double negativeMark;
  final int optionsCount;
  final String paperScanMode;
  final bool allowInApp;
  final String? questionPaperPath;
  final List<ExamQuestion> questions;

  ExamModel({
    required this.id,
    required this.title,
    required this.description,
    required this.durationMinutes,
    required this.positiveMark,
    required this.negativeMark,
    required this.optionsCount,
    required this.paperScanMode,
    required this.allowInApp,
    this.questionPaperPath,
    required this.questions,
  });

  factory ExamModel.fromJson(Map<String, dynamic> json) {
    return ExamModel(
      id: json['id'] as String,
      title: json['title'] as String? ?? '',
      description: json['description'] as String? ?? '',
      durationMinutes: (json['durationMinutes'] as num?)?.toInt() ?? 30,
      positiveMark: (json['positiveMark'] as num?)?.toDouble() ?? 1.0,
      negativeMark: (json['negativeMark'] as num?)?.toDouble() ?? 0.0,
      optionsCount: (json['optionsCount'] as num?)?.toInt() ?? 4,
      paperScanMode: json['paperScanMode'] as String? ?? 'BOTH',
      allowInApp: json['allowInApp'] as bool? ?? true,
      questionPaperPath: json['questionPaperPath'] as String?,
      questions: (json['questions'] as List<dynamic>? ?? [])
          .map((q) => ExamQuestion.fromJson(q as Map<String, dynamic>))
          .toList(),
    );
  }
}

class DetectionItem {
  final int questionNumber;
  final String? detectedOption;
  final String status;
  final double confidence;
  final String? note;

  DetectionItem({
    required this.questionNumber,
    required this.detectedOption,
    required this.status,
    required this.confidence,
    this.note,
  });

  factory DetectionItem.fromJson(Map<String, dynamic> json) {
    return DetectionItem(
      questionNumber: (json['questionNumber'] as num).toInt(),
      detectedOption: json['detectedOption'] as String?,
      status: json['status'] as String? ?? 'blank',
      confidence: (json['confidence'] as num?)?.toDouble() ?? 0.0,
      note: json['note'] as String?,
    );
  }
}

class SubmissionModel {
  final String id;
  final String examId;
  final String studentName;
  final String studentRoll;
  final String mode;
  final String status;
  final Map<String, String?> answers;
  final List<DetectionItem> detections;
  final String? annotatedImagePath;
  final double score;
  final double maxScore;
  final int correctCount;
  final int wrongCount;
  final int blankCount;
  final String createdAt;

  SubmissionModel({
    required this.id,
    required this.examId,
    required this.studentName,
    required this.studentRoll,
    required this.mode,
    required this.status,
    required this.answers,
    required this.detections,
    required this.annotatedImagePath,
    required this.score,
    required this.maxScore,
    required this.correctCount,
    required this.wrongCount,
    required this.blankCount,
    required this.createdAt,
  });

  factory SubmissionModel.fromJson(Map<String, dynamic> json) {
    final rawAnswers = json['answers'] as Map<String, dynamic>? ?? {};
    final parsedAnswers = rawAnswers.map((k, v) => MapEntry(k, v?.toString()));
    final rawDetections = json['detections'] as List<dynamic>? ?? [];
    return SubmissionModel(
      id: json['id'] as String,
      examId: json['examId'] as String,
      studentName: json['studentName'] as String? ?? '',
      studentRoll: json['studentRoll'] as String? ?? '',
      mode: json['mode'] as String? ?? '',
      status: json['status'] as String? ?? '',
      answers: parsedAnswers,
      detections: rawDetections.map((d) => DetectionItem.fromJson(d as Map<String, dynamic>)).toList(),
      annotatedImagePath: json['annotatedImagePath'] as String?,
      score: (json['score'] as num?)?.toDouble() ?? 0,
      maxScore: (json['maxScore'] as num?)?.toDouble() ?? 0,
      correctCount: (json['correctCount'] as num?)?.toInt() ?? 0,
      wrongCount: (json['wrongCount'] as num?)?.toInt() ?? 0,
      blankCount: (json['blankCount'] as num?)?.toInt() ?? 0,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class ParsedPdfResponse {
  final String titleSuggestion;
  final int optionsCount;
  final List<ExamQuestion> questions;
  final String parserUsed;
  final int totalPages;
  final List<String> warnings;
  final String questionPaperPath;

  ParsedPdfResponse({
    required this.titleSuggestion,
    required this.optionsCount,
    required this.questions,
    required this.parserUsed,
    required this.totalPages,
    required this.warnings,
    required this.questionPaperPath,
  });

  factory ParsedPdfResponse.fromJson(Map<String, dynamic> json) {
    return ParsedPdfResponse(
      titleSuggestion: json['titleSuggestion'] as String? ?? 'Imported PDF Exam',
      optionsCount: (json['optionsCount'] as num?)?.toInt() ?? 4,
      questions: (json['questions'] as List<dynamic>? ?? [])
          .map((q) => ExamQuestion.fromJson(q as Map<String, dynamic>))
          .toList(),
      parserUsed: json['parserUsed'] as String? ?? 'local_text',
      totalPages: (json['totalPages'] as num?)?.toInt() ?? 1,
      warnings: (json['warnings'] as List<dynamic>? ?? []).map((w) => w.toString()).toList(),
      questionPaperPath: json['questionPaperPath'] as String? ?? '',
    );
  }
}

class ScanResponse {
  final SubmissionModel submission;
  final bool needsReview;
  final String? qrPayload;
  final String? detectedRoll;
  final String? providerUsed;

  ScanResponse({
    required this.submission,
    required this.needsReview,
    this.qrPayload,
    this.detectedRoll,
    this.providerUsed,
  });
}

class BatchScanItem {
  final String filename;
  final bool ok;
  SubmissionModel? submission;
  bool needsReview;
  final String? detectedRoll;
  final String? error;

  BatchScanItem({
    required this.filename,
    required this.ok,
    this.submission,
    this.needsReview = false,
    this.detectedRoll,
    this.error,
  });

  factory BatchScanItem.fromJson(Map<String, dynamic> json) {
    return BatchScanItem(
      filename: json['filename'] as String? ?? 'sheet.jpg',
      ok: json['ok'] as bool? ?? false,
      submission: json['submission'] != null
          ? SubmissionModel.fromJson(json['submission'] as Map<String, dynamic>)
          : null,
      needsReview: json['needsReview'] as bool? ?? false,
      detectedRoll: json['detectedRoll'] as String?,
      error: json['error'] as String?,
    );
  }
}

class QuestionAnalyticsModel {
  final int questionNumber;
  final String prompt;
  final String correctOption;
  final int correctCount;
  final int wrongCount;
  final int blankCount;
  final double accuracyPercent;
  final Map<String, int> optionCounts;

  QuestionAnalyticsModel({
    required this.questionNumber,
    required this.prompt,
    required this.correctOption,
    required this.correctCount,
    required this.wrongCount,
    required this.blankCount,
    required this.accuracyPercent,
    required this.optionCounts,
  });

  factory QuestionAnalyticsModel.fromJson(Map<String, dynamic> json) {
    final rawCounts = json['optionCounts'] as Map<String, dynamic>? ?? {};
    return QuestionAnalyticsModel(
      questionNumber: (json['questionNumber'] as num).toInt(),
      prompt: json['prompt'] as String? ?? '',
      correctOption: json['correctOption'] as String? ?? 'A',
      correctCount: (json['correctCount'] as num?)?.toInt() ?? 0,
      wrongCount: (json['wrongCount'] as num?)?.toInt() ?? 0,
      blankCount: (json['blankCount'] as num?)?.toInt() ?? 0,
      accuracyPercent: (json['accuracyPercent'] as num?)?.toDouble() ?? 0,
      optionCounts: rawCounts.map((k, v) => MapEntry(k, (v as num).toInt())),
    );
  }
}

class ExamAnalyticsModel {
  final String examId;
  final String examTitle;
  final int totalSubmissions;
  final int finalizedCount;
  final int pendingReviewCount;
  final double averageScore;
  final double averagePercent;
  final double highestScore;
  final double lowestScore;
  final double passRatePercent;
  final List<QuestionAnalyticsModel> questionStats;

  ExamAnalyticsModel({
    required this.examId,
    required this.examTitle,
    required this.totalSubmissions,
    required this.finalizedCount,
    required this.pendingReviewCount,
    required this.averageScore,
    required this.averagePercent,
    required this.highestScore,
    required this.lowestScore,
    required this.passRatePercent,
    required this.questionStats,
  });

  factory ExamAnalyticsModel.fromJson(Map<String, dynamic> json) {
    return ExamAnalyticsModel(
      examId: json['examId'] as String? ?? '',
      examTitle: json['examTitle'] as String? ?? '',
      totalSubmissions: (json['totalSubmissions'] as num?)?.toInt() ?? 0,
      finalizedCount: (json['finalizedCount'] as num?)?.toInt() ?? 0,
      pendingReviewCount: (json['pendingReviewCount'] as num?)?.toInt() ?? 0,
      averageScore: (json['averageScore'] as num?)?.toDouble() ?? 0,
      averagePercent: (json['averagePercent'] as num?)?.toDouble() ?? 0,
      highestScore: (json['highestScore'] as num?)?.toDouble() ?? 0,
      lowestScore: (json['lowestScore'] as num?)?.toDouble() ?? 0,
      passRatePercent: (json['passRatePercent'] as num?)?.toDouble() ?? 0,
      questionStats: (json['questionStats'] as List<dynamic>? ?? [])
          .map((q) => QuestionAnalyticsModel.fromJson(q as Map<String, dynamic>))
          .toList(),
    );
  }
}

class ExamApiClient {
  String baseUrl;
  String? token;

  ExamApiClient({String? initialBaseUrl, this.token})
      : baseUrl = initialBaseUrl ?? _defaultBaseUrl();

  static const String _envBaseUrl = String.fromEnvironment('API_BASE_URL');

  static String _defaultBaseUrl() {
    if (_envBaseUrl.isNotEmpty) {
      return _envBaseUrl.replaceAll(RegExp(r'/+$'), '');
    }
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      return 'http://10.0.2.2:4000';
    }
    return 'http://localhost:4000';
  }

  Map<String, String> _authHeaders({bool jsonContent = false}) {
    return {
      if (jsonContent) 'Content-Type': 'application/json',
      if (token != null && token!.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  String omrSheetUrl(
    String examId, {
    int? questionCount,
    int? optionsCount,
    String? title,
  }) {
    final uri = Uri.parse('$baseUrl/api/exams/$examId/omr-sheet').replace(
      queryParameters: {
        if (questionCount != null) 'questionCount': '$questionCount',
        if (optionsCount != null) 'optionsCount': '$optionsCount',
        if (title != null && title.trim().isNotEmpty) 'title': title.trim(),
        if (token != null && token!.isNotEmpty) 'token': token!,
      },
    );
    return uri.toString();
  }

  String exportCsvUrl(String examId) {
    final uri = Uri.parse('$baseUrl/api/exams/$examId/export.csv').replace(
      queryParameters: {
        if (token != null && token!.isNotEmpty) 'token': token!,
      },
    );
    return uri.toString();
  }

  Future<AuthResult> login(String email, String password) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/auth/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'email': email, 'password': password}),
    );
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) {
      throw Exception(data['error'] ?? 'Login failed');
    }
    final authToken = data['token'] as String;
    token = authToken;
    return AuthResult(token: authToken, user: UserModel.fromJson(data['user'] as Map<String, dynamic>));
  }

  Future<AuthResult> register({
    required String name,
    required String email,
    required String password,
    required String role,
    String rollNumber = '',
  }) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/auth/register'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'name': name,
        'email': email,
        'password': password,
        'role': role,
        'rollNumber': rollNumber,
      }),
    );
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 201) {
      throw Exception(data['error'] ?? 'Registration failed');
    }
    final authToken = data['token'] as String;
    token = authToken;
    return AuthResult(token: authToken, user: UserModel.fromJson(data['user'] as Map<String, dynamic>));
  }

  Future<List<ExamModel>> listExams() async {
    final res = await http.get(Uri.parse('$baseUrl/api/exams'), headers: _authHeaders());
    if (res.statusCode != 200) throw Exception('Failed to load exams (${res.statusCode})');
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return (data['exams'] as List<dynamic>)
        .map((e) => ExamModel.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<ExamModel> getExamForTaking(String id) async {
    final res = await http.get(Uri.parse('$baseUrl/api/exams/$id?mode=take'), headers: _authHeaders());
    if (res.statusCode != 200) throw Exception('Failed to load exam');
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return ExamModel.fromJson(data['exam'] as Map<String, dynamic>);
  }

  Future<ParsedPdfResponse> parseExamPdf(File file) async {
    final req = http.MultipartRequest('POST', Uri.parse('$baseUrl/api/exams/parse-pdf'));
    req.headers.addAll(_authHeaders());
    req.files.add(await http.MultipartFile.fromPath('file', file.path));
    final streamed = await req.send();
    final body = await streamed.stream.bytesToString();
    final data = jsonDecode(body) as Map<String, dynamic>;
    if (streamed.statusCode != 200) {
      throw Exception(data['error'] ?? 'Failed to parse PDF');
    }
    return ParsedPdfResponse.fromJson(data);
  }

  Future<ExamModel> createExam({
    required String title,
    required String description,
    required int durationMinutes,
    required double positiveMark,
    required double negativeMark,
    required int optionsCount,
    required String paperScanMode,
    required bool allowInApp,
    String? questionPaperPath,
    required List<ExamQuestion> questions,
  }) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/exams'),
      headers: _authHeaders(jsonContent: true),
      body: jsonEncode({
        'title': title,
        'description': description,
        'durationMinutes': durationMinutes,
        'positiveMark': positiveMark,
        'negativeMark': negativeMark,
        'optionsCount': optionsCount,
        'paperScanMode': paperScanMode,
        'allowInApp': allowInApp,
        'questionPaperPath': ?questionPaperPath,
        'questions': questions.map((q) => q.toJson()).toList(),
      }),
    );
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 201) {
      throw Exception(data['error'] ?? 'Failed to create exam');
    }
    return ExamModel.fromJson(data['exam'] as Map<String, dynamic>);
  }

  Future<void> uploadQuestionPaper(String examId, XFile file) async {
    final req = http.MultipartRequest(
      'POST',
      Uri.parse('$baseUrl/api/exams/$examId/question-paper'),
    );
    req.headers.addAll(_authHeaders());
    final bytes = await file.readAsBytes();
    req.files.add(http.MultipartFile.fromBytes('paper', bytes, filename: file.name));
    final streamed = await req.send();
    if (streamed.statusCode != 200) {
      final body = await streamed.stream.bytesToString();
      throw Exception('Failed to upload question paper: $body');
    }
  }

  Future<void> deleteExam(String examId) async {
    final res = await http.delete(Uri.parse('$baseUrl/api/exams/$examId'), headers: _authHeaders());
    if (res.statusCode != 200) {
      throw Exception('Failed to delete exam');
    }
  }

  Future<SubmissionModel> submitInApp({
    required String examId,
    required String studentName,
    required String studentRoll,
    required Map<String, String?> answers,
  }) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/exams/$examId/submit-in-app'),
      headers: _authHeaders(jsonContent: true),
      body: jsonEncode({
        'studentName': studentName,
        'studentRoll': studentRoll,
        'answers': answers,
      }),
    );
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 201) {
      throw Exception(data['error'] ?? 'Submission failed');
    }
    return SubmissionModel.fromJson(data['submission'] as Map<String, dynamic>);
  }

  Future<ScanResponse> scanPaper({
    required String examId,
    required String studentName,
    required String studentRoll,
    required String scanMode,
    required List<XFile> files,
  }) async {
    final req = http.MultipartRequest('POST', Uri.parse('$baseUrl/api/exams/$examId/scan'));
    req.headers.addAll(_authHeaders());
    req.fields['studentName'] = studentName;
    req.fields['studentRoll'] = studentRoll;
    req.fields['scanMode'] = scanMode;

    for (final file in files) {
      final bytes = await file.readAsBytes();
      req.files.add(
        http.MultipartFile.fromBytes('files', bytes, filename: file.name),
      );
    }

    final streamed = await req.send();
    final body = await streamed.stream.bytesToString();
    final data = jsonDecode(body) as Map<String, dynamic>;
    if (streamed.statusCode != 201) {
      throw Exception(data['error'] ?? 'Scan failed');
    }
    return ScanResponse(
      submission: SubmissionModel.fromJson(data['submission'] as Map<String, dynamic>),
      needsReview: data['needsReview'] as bool? ?? false,
      qrPayload: data['qrPayload'] as String?,
      detectedRoll: data['detectedRoll'] as String?,
      providerUsed: data['providerUsed'] as String?,
    );
  }

  Future<List<BatchScanItem>> scanBatch({
    required String examId,
    required List<XFile> files,
  }) async {
    final req = http.MultipartRequest('POST', Uri.parse('$baseUrl/api/exams/$examId/scan-batch'));
    req.headers.addAll(_authHeaders());

    for (final file in files) {
      final bytes = await file.readAsBytes();
      req.files.add(http.MultipartFile.fromBytes('files', bytes, filename: file.name));
    }

    final streamed = await req.send();
    final body = await streamed.stream.bytesToString();
    final data = jsonDecode(body) as Map<String, dynamic>;
    if (streamed.statusCode != 201) {
      throw Exception(data['error'] ?? 'Batch scan failed');
    }
    return (data['results'] as List<dynamic>)
        .map((r) => BatchScanItem.fromJson(r as Map<String, dynamic>))
        .toList();
  }

  Future<SubmissionModel> confirmSubmission(
    String submissionId, {
    required Map<String, String?> answers,
    String? studentName,
    String? studentRoll,
  }) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/submissions/$submissionId/confirm'),
      headers: _authHeaders(jsonContent: true),
      body: jsonEncode({
        'answers': answers,
        'studentName': ?studentName,
        'studentRoll': ?studentRoll,
      }),
    );
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) {
      throw Exception(data['error'] ?? 'Failed to confirm');
    }
    return SubmissionModel.fromJson(data['submission'] as Map<String, dynamic>);
  }

  Future<List<SubmissionModel>> listSubmissions({String? examId}) async {
    final url = examId != null
        ? '$baseUrl/api/submissions?examId=${Uri.encodeQueryComponent(examId)}'
        : '$baseUrl/api/submissions';
    final res = await http.get(Uri.parse(url), headers: _authHeaders());
    if (res.statusCode != 200) throw Exception('Failed to load submissions');
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return (data['submissions'] as List<dynamic>)
        .map((s) => SubmissionModel.fromJson(s as Map<String, dynamic>))
        .toList();
  }

  Future<ExamAnalyticsModel> getAnalytics(String examId) async {
    final res = await http.get(Uri.parse('$baseUrl/api/exams/$examId/analytics'), headers: _authHeaders());
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) {
      throw Exception(data['error'] ?? 'Failed to load analytics');
    }
    return ExamAnalyticsModel.fromJson(data['analytics'] as Map<String, dynamic>);
  }
}
