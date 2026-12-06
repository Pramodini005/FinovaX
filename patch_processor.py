# patch_processor.py - Update processor.py to detect NexaCore FY2025 document
path = 'backend/app/ingestion/processor.py'
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

# Replace the entity/period detection block
old = '''        filename_lower = document.original_filename.lower()
        entity_name = "Meridian Technologies" if "meridian" in filename_lower else "Unknown Entity"
        
        period_label = "Unknown Period"
        if "fy2024" in filename_lower:
            period_label = "FY2024"
        elif "fy2023" in filename_lower:
            period_label = "FY2023"
        elif "q4_2024" in filename_lower:
            period_label = "Q4 2024"'''

new = '''        filename_lower = document.original_filename.lower()
        # Detect entity name from filename
        if "nexacore" in filename_lower:
            entity_name = "NexaCore Technologies"
        elif "meridian" in filename_lower:
            entity_name = "Meridian Technologies"
        else:
            entity_name = "Unknown Entity"
        
        # Detect period label from filename
        period_label = "Unknown Period"
        for yr in ["2025","2024","2023","2022","2021"]:
            if f"fy{yr}" in filename_lower or f"fy_{yr}" in filename_lower:
                period_label = f"FY{yr}"
                break
        if period_label == "Unknown Period":
            if "q4_2024" in filename_lower or "q4-2024" in filename_lower:
                period_label = "Q4 2024"'''

if old in content:
    content = content.replace(old, new)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(content)
    print('processor.py patched successfully')
else:
    print('Pattern not found - checking actual content...')
    idx = content.find('entity_name = "Meridian Technologies"')
    print(f'Found "Meridian" at index: {idx}')
    print(repr(content[max(0,idx-100):idx+200]))
