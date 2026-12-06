import asyncio, sys, os, json
sys.path.insert(0,'backend')
os.environ['LLM_MODEL']='gemini-2.5-flash'
from app.core import llm_service; llm_service._llm = None

RESULTS={}

async def main():
    doc_path='data/sample_documents/real_world_report_FY2025.txt'
    with open(doc_path,'r',encoding='utf-8') as f: doc_text=f.read()
    print(f'[1] Document: PASS ({len(doc_text)} chars)')
    RESULTS['document']='PASS'

    from app.ingestion.parsers.txt_parser import parse_txt
    parsed=parse_txt(doc_path)
    assert parsed.pages and parsed.pages[0].text.strip()
    print(f'[2] TXT Parser: PASS')
    RESULTS['parsing']='PASS'

    from app.ingestion.cleaner import clean_text
    from app.ingestion.chunker import chunk_text
    chunks=chunk_text(clean_text(parsed.pages[0].text),page_number=1,source_type='text')
    assert chunks
    print(f'[3] Chunker: PASS ({len(chunks)} chunks)')
    RESULTS['chunking']='PASS'

    from app.rag.embeddings import generate_embeddings
    embs=generate_embeddings([c.content for c in chunks[:2]])
    assert len(embs)==2 and len(embs[0])>0
    print(f'[4] Embeddings: PASS ({len(embs[0])} dims)')
    RESULTS['embeddings']='PASS'

    print('[5] LLM extraction (gemini-2.5-flash)...')
    from app.extraction.normalizer import FinancialDataNormalizer
    extracted=await FinancialDataNormalizer().extract_from_text_llm(
        text_content=doc_text,document_id='test-nexacore-fy2025',
        entity_name='NexaCore Technologies',period_label='FY2025')
    ef={r.field_name:r.value for r in extracted}
    print(f'    Extracted {len(ef)} fields: {list(ef.keys())}')
    RESULTS['extraction']='PASS' if ef else 'FAIL'
    RESULTS['extracted_fields']=list(ef.keys())
    RESULTS['extracted_count']=len(ef)

    RATIO_INPUTS={'current_ratio':['total_current_assets','total_current_liabilities'],
                  'quick_ratio':['total_current_assets','inventory','total_current_liabilities'],
                  'net_profit_margin':['net_income','revenue'],
                  'gross_profit_margin':['gross_profit','revenue'],
                  'return_on_assets':['net_income','total_assets'],
                  'return_on_equity':['net_income','total_equity'],
                  'debt_to_equity':['total_debt','total_equity'],
                  'interest_coverage':['operating_profit','interest_expense'],
                  'asset_turnover':['revenue','total_assets']}
    print('\n[6] Field coverage:')
    cov={}
    for ratio,fields in RATIO_INPUTS.items():
        miss=[f for f in fields if f not in ef]
        cov[ratio]='PASS' if not miss else f'MISSING:{miss}'
        print(f'    {ratio}: {cov[ratio]}')
    RESULTS['field_coverage']=cov

    from app.analysis.ratios import FinancialRatioCalculator
    rr=FinancialRatioCalculator().calculate_all(ef)
    print('\n[7] Ratio results:')
    rrd={}
    for name,r in rr.items():
        if r.value is not None: print(f'    {name}: {float(r.value):.4f} {r.unit} -- PASS'); rrd[name]={'value':float(r.value),'status':'PASS'}
        elif r.missing: print(f'    {name}: N/A missing:{r.missing} -- MISSING'); rrd[name]={'value':None,'status':f'MISSING:{r.missing}'}
        else: print(f'    {name}: ERROR:{r.error}'); rrd[name]={'value':None,'status':f'ERROR:{r.error}'}
    RESULTS['ratios']=rrd
    RESULTS['all_ratios_computed']='PASS' if all(v['value'] is not None for v in rrd.values()) else 'PARTIAL'

    print('\n[8] Generating report with SVG charts...')
    from app.agents.report_agent import ReportGenerationAgent
    ratio_dicts={name:r.to_dict() for name,r in rr.items()}
    completeness={f:(f in ef) for f in ['revenue','cost_of_goods_sold','gross_profit','net_income','total_current_assets','total_current_liabilities','inventory','total_assets','total_liabilities','total_debt','total_equity','operating_profit','interest_expense']}
    mock_findings=[{'finding_id':'test-001','agent_name':'financial_analysis','claim_text':'Financial analysis completed',
                    'finding_type':'analysis','severity':'low','details':ratio_dicts,'supporting_evidence':[],
                    'requires_human_review':False,'review_reason':None,
                    'interpretation':'NexaCore delivered strong FY2025 results with gross margin of 58.2%, net margin of 15.3%, current ratio of 2.05x, and ROE of 35.0%, demonstrating excellent operational efficiency and financial health.',
                    'data_completeness':completeness}]
    agent=ReportGenerationAgent()
    html=agent.generate_html_report('NexaCore Technologies','FY2025',mock_findings)
    assert html and len(html)>1000

    checks={'banner_embedded':('<img' in html and 'data:image' in html),
            'svg_charts':('<svg' in html),'no_script_tags':('<script' not in html.lower()),
            'ratio_table':('ratio-table' in html),'metric_cards':('metric-card' in html),
            'chart_boxes':('chart-box' in html),'no_external_js':('cdn.jsdelivr' not in html),
            'executive_summary':('Executive Summary' in html),'footer':('FINOVAX' in html)}
    print('\n[9] HTML validation:')
    for k,v in checks.items():
        print(f'    {k}: {"PASS" if v else "FAIL"}')
    RESULTS['html_checks']={k:('PASS' if v else 'FAIL') for k,v in checks.items()}
    RESULTS['dompurify_compatible']='PASS' if checks['no_script_tags'] and checks['no_external_js'] else 'FAIL'
    RESULTS['svg_chart_count']=html.count('<svg ')
    RESULTS['report_generated']='PASS'

    rpath='data/sample_documents/assets/nexacore_fy2025_report_preview.html'
    os.makedirs(os.path.dirname(rpath),exist_ok=True)
    with open(rpath,'w',encoding='utf-8') as f: f.write(html)
    print(f'\n[10] Report saved: {rpath} ({len(html)} chars, {RESULTS["svg_chart_count"]} SVG charts)')
    RESULTS['report_persisted']='PASS'

    print('\n'+'='*60)
    print('FINAL VERIFICATION REPORT')
    print('='*60)
    print(json.dumps(RESULTS,indent=2))

asyncio.run(main())
