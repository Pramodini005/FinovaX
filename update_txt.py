import os

fy24 = '''MERIDIAN TECHNOLOGIES - ANNUAL REPORT FY2024

MANAGEMENT DISCUSSION & ANALYSIS
FY2024 was a year of steady growth for Meridian Technologies. We expanded our core product lines and entered two new regional markets. 
Our Total Revenue reached ,000,000. Our Cost of Goods Sold was ,000, resulting in a Gross Profit of ,000. We successfully managed our Operating Expenses at ,000, leading to a Net Income of ,000.

FINANCIAL POSITION
Our balance sheet remains strong. We ended the year with Total Current Assets of ,000 and Total Assets of ,300,000. 
On the liabilities side, our Total Current Liabilities stood at ,000, while Total Liabilities were ,000. Our Total Debt is well managed at ,000. 
This leaves us with a solid Total Equity position of ,000.

OUTLOOK
We anticipate continued growth in FY2025, targeting a 10% increase in revenue. 
Management plans to invest heavily in R&D to maintain our competitive edge in the market.'''

fy23 = '''MERIDIAN TECHNOLOGIES - ANNUAL REPORT FY2023

MANAGEMENT DISCUSSION & ANALYSIS
FY2023 was a stabilizing year for Meridian Technologies. 
Our Total Revenue was ,000. Our Cost of Goods Sold was ,000, giving a Gross Profit of ,000. Operating Expenses were ,000, resulting in a Net Income of ,000.

FINANCIAL POSITION
Our financial position is healthy. Total Current Assets were ,000 and Total Assets were ,100,000. 
Our Total Current Liabilities were ,000, and Total Liabilities were ,000. Total Debt stood at ,000. 
Total Equity was ,000.'''

fy22 = '''MERIDIAN TECHNOLOGIES - ANNUAL REPORT FY2022

MANAGEMENT DISCUSSION & ANALYSIS
FY2022 showed consistent performance for Meridian Technologies. 
Total Revenue reached ,000, while Cost of Goods Sold was ,000, generating a Gross Profit of ,000. After Operating Expenses of ,000, Net Income was ,000.

FINANCIAL POSITION
Our liquidity remained stable. Total Current Assets were ,000, out of Total Assets of ,000. 
Total Current Liabilities were reported at ,000, and Total Liabilities at ,000, with Total Debt of ,000. 
Total Equity ended the year at ,000.'''

with open('data/sample_documents/meridian_annual_report_FY2024.txt', 'w', encoding='utf-8') as f:
    f.write(fy24)
with open('data/sample_documents/meridian_annual_report_FY2023.txt', 'w', encoding='utf-8') as f:
    f.write(fy23)
with open('data/sample_documents/meridian_annual_report_FY2022.txt', 'w', encoding='utf-8') as f:
    f.write(fy22)
