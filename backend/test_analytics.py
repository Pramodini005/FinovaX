import httpx
import asyncio

async def main():
    async with httpx.AsyncClient() as client:
        res = await client.post('http://127.0.0.1:8000/api/auth/login', json={'email':'eva@gmail.com', 'password':'password123'})
        token = res.json().get('access_token')
        res = await client.get('http://127.0.0.1:8000/api/analytics/historical', headers={'Authorization': 'Bearer '+token})
        print(res.text)

asyncio.run(main())
