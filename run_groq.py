import os
from groq import Groq

# Automatically read GROQ_API_KEY from environment or .env.local
api_key = os.getenv("GROQ_API_KEY")
if not api_key and os.path.exists(".env.local"):
    with open(".env.local") as f:
        for line in f:
            if line.startswith("GROQ_API_KEY="):
                api_key = line.strip().split("=", 1)[1]

client = Groq(api_key=api_key)

completion = client.chat.completions.create(
    model="openai/gpt-oss-20b",
    messages=[
        {
            "role": "user",
            "content": "Explain why fast inference is critical for reasoning models"
        }
    ]
)

print(completion.choices[0].message.content)
