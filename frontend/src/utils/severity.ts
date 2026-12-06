export type SeverityLevel = 'low' | 'medium' | 'high' | 'critical'

export const severityClass: Record<string, string> = {
  low: 'severity-low',
  medium: 'severity-medium',
  high: 'severity-high',
  critical: 'severity-critical',
}

export const severityColor: Record<string, string> = {
  low: '#60a5fa',
  medium: '#f59e0b',
  high: '#f97316',
  critical: '#ef4444',
}

export const severityLabel: Record<string, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
}

export const statusClass: Record<string, string> = {
  pending: 'badge-pending',
  processing: 'badge-processing',
  completed: 'badge-completed',
  failed: 'badge-failed',
  running: 'badge-running',
  awaiting_approval: 'badge-processing',
  PENDING: 'badge-pending',
  APPROVED: 'badge-completed',
  REJECTED: 'badge-failed',
  NEEDS_REVISION: 'badge-processing',
}

export const statusLabel: Record<string, string> = {
  pending: 'Pending',
  processing: 'Processing',
  completed: 'Completed',
  failed: 'Failed',
  running: 'Running',
  awaiting_approval: 'Awaiting Approval',
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  NEEDS_REVISION: 'Needs Revision',
}
