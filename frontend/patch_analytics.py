path = r'c:\Users\pramo\OneDrive\Desktop\finnovax\frontend\src\api\analytics.ts'
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()
content = content.replace("'/analytics/historical'", "'/api/analytics/historical'")
with open(path, 'w', encoding='utf-8') as f:
    f.write(content)
print('Patched successfully!')
