export type SeverityLevel = 'low' | 'medium' | 'high' | 'critical'
export type WorkflowStep =
  | 'routing'
  | 'retrieval'
  | 'financial_analysis'
  | 'risk_assessment'
  | 'compliance_check'
  | 'groundedness'
  | 'confidence'
  | 'human_approval'
  | 'report_generation'

export const ALL_WORKFLOW_STEPS: WorkflowStep[] = [
  'routing',
  'retrieval',
  'financial_analysis',
  'risk_assessment',
  'compliance_check',
  'groundedness',
  'confidence',
  'human_approval',
  'report_generation',
]

export const STEP_LABELS: Record<WorkflowStep, string> = {
  routing: 'Finance Manager',
  retrieval: 'Document Retrieval',
  financial_analysis: 'Financial Analysis',
  risk_assessment: 'Risk Assessment',
  compliance_check: 'Compliance Check',
  groundedness: 'Groundedness Verification',
  confidence: 'Confidence Scoring',
  human_approval: 'Human Approval',
  report_generation: 'Report Generation',
}
