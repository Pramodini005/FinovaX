# Dynamic Overview & Realistic Data Implementation Plan

This plan addresses your request to make the Overview page entirely dynamic based on the uploaded documents and to provide realistic, multi-year sample documents to demonstrate the project capabilities.

## Proposed Changes

### 1. Realistic Sample Documents (FY2021 - FY2023)
- **Create Sample Text Files**: I will generate three new sample annual reports (`meridian_annual_report_FY2021.txt`, `meridian_annual_report_FY2022.txt`, and `meridian_annual_report_FY2023.txt`) in the `data/sample_documents` directory.
- **Realistic Financial Data**: These documents will contain a narrative structure that includes specific values for Revenue, Net Income, Operating Expenses, Total Assets, and Total Liabilities, showing a realistic growth trajectory leading up to the existing FY2024 document.

### 2. Backend Updates (`analytics.py`)
- **New Historical Endpoint**: I will create a new endpoint (e.g., `/api/analytics/historical`) that queries the `FinancialDataRecord` table in the database.
- **Aggregation**: The endpoint will aggregate extracted financial data (Revenue, Net Profit, Assets, etc.) and group it by `period_label` (e.g., FY2021, FY2022) for the primary entity ("Meridian Technologies"). 

### 3. Frontend Updates (`OverviewPage.tsx`)
- **Dynamic Charting**: I will update the `OverviewPage` to fetch data from the new historical endpoint using React Query. 
- **Strict Data Binding**: The charts (Revenue vs Expenses, Net Profit) and Health Metrics will no longer use mock data. They will purely reflect the number of years of data extracted from the documents you upload.
- **Empty States**: If no documents have been processed yet, the overview page will cleanly display an empty state encouraging the user to run a workflow first.

## Open Questions

> [!IMPORTANT]  
> Since the Overview page aggregates data, it needs an "Entity Name" to filter by. Should I hardcode it to look for "Meridian Technologies" (your sample company) for the demonstration, or would you prefer a dropdown in the UI to select which company to view?

## Verification Plan
1. Create the new sample documents.
2. Update the backend and frontend code to implement the dynamic data flow.
3. Run a workflow on the sample documents to populate the database.
4. Verify the `OverviewPage` dynamically renders the exact number of years based on the workflow results.
