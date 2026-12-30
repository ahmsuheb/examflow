import 'package:flutter_test/flutter_test.dart';
import 'package:exam_app_mobile/main.dart';

void main() {
  testWidgets('ExamFlow app renders title', (WidgetTester tester) async {
    await tester.pumpWidget(const ExamFlowMobileApp());
    expect(find.text('ExamFlow'), findsOneWidget);
  });
}
