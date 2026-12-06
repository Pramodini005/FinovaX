import httpx
import asyncio

async def main():
    async with httpx.AsyncClient() as client:
        # Just use direct DB access to see what it returns, no auth needed
        import sqlite3
        conn = sqlite3.connect('finnovax.db')
        conn.row_factory = sqlite3.Row
        records = conn.execute('SELECT * FROM financial_data ORDER BY period_label ASC').fetchall()
        periods = {}
        for r in records:
            p = r['period_label']
            if p not in periods:
                periods[p] = {}
            periods[p][r['field_name']] = float(r['value'])
            
        output = []
        for period, data in periods.items():
            output.append({
                'period': period,
                'revenue': data.get('revenue', 0),
                'expenses': data.get('operating_expenses', 0),
                'profit': data.get('net_income', 0),
                'total_assets': data.get('total_assets', 0),
                'total_liabilities': data.get('total_liabilities', 0),
                'total_equity': data.get('total_equity', 0),
                'total_debt': data.get('total_debt', 0),
                'gross_profit': data.get('gross_profit', 0)
            })
        print(output)

asyncio.run(main())
