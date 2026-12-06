import base64, os

banner_path = r'data\sample_documents\assets\finovax_report_banner.jpg'
with open(banner_path, 'rb') as f:
    encoded = base64.b64encode(f.read()).decode('utf-8')
print(f'Base64 length: {len(encoded)} chars')
print(f'First 80 chars: {encoded[:80]}')
