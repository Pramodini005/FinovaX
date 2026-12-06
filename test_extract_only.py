"""Fix: reset LLM cache and rerun extraction test with correct model."""
import asyncio, sys, os
sys.path.insert(0, 'backend')
os.environ['LLM_MODEL'] = 'gemini-2.5-flash'

# Reset cached LLM
from app.core import llm_service
llm_service._llm = None

from app.core.config import settings
print(f"Model in config: {settings.llm_model}")

from app.core.llm_service import get_llm
llm = get_llm()
print(f"LLM initialized: {llm.model}")

async def main():
    with open('data/sample_documents/real_world_report_FY2025.txt','r',encoding='utf-8') as f:
        doc_text = f.read()
    
    from app.extraction.normalizer import FinancialDataNormalizer
    normalizer = FinancialDataNormalizer()
    extracted = await normalizer.extract_from_text_llm(
        text_content=doc_text,
        document_id='test-nexacore-fy2025',
        entity_name='NexaCore Technologies',
        period_label='FY2025'
    )
    fields = {r.field_name: float(r.value) for r in extracted}
    print(f'Extracted {len(fields)} fields:')
    for k,v in fields.items():
        print(f'  {k}: {v}')
    return fields

asyncio.run(main())
