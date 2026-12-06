import base64, shutil, os

src = r'C:\Users\pramo\.gemini\antigravity-ide\brain\fcd0d2d7-19af-4464-95b5-50b156bdfb98\nexacore_report_banner_1790150942756.jpg'
dst = r'data\sample_documents\assets\finovax_report_banner.jpg'
os.makedirs(os.path.dirname(dst), exist_ok=True)
shutil.copy2(src, dst)
print('Banner copied to', dst)
print('Size:', os.path.getsize(dst), 'bytes')
