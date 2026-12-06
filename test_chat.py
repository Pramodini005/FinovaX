import asyncio, httpx

async def main():
    async with httpx.AsyncClient() as client:
        res = await client.post('http://127.0.0.1:8000/api/auth/login', json={'email':'eva@gmail.com', 'password':'password123'})
        token = res.json().get('access_token')
        
        chat_req = {
            'query': 'What was the net income for FY2024?'
        }
        res2 = await client.post('http://127.0.0.1:8000/api/chat/query', headers={'Authorization': 'Bearer '+token}, json=chat_req)
        print(res2.status_code)
        print(res2.text)

asyncio.run(main())
