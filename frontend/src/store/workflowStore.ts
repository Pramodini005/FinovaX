import { create } from 'zustand'
import type { WorkflowResponse } from '@/types/api'

interface WorkflowState {
  activeWorkflow: WorkflowResponse | null
  setActiveWorkflow: (w: WorkflowResponse | null) => void
}

export const useWorkflowStore = create<WorkflowState>()((set) => ({
  activeWorkflow: null,
  setActiveWorkflow: (w) => set({ activeWorkflow: w }),
}))
