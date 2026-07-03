const API_KEY = process.env.DEEPSEEK_API_KEY;
const API_URL = "https://api.deepseek.com/v1/chat/completions";
const MODEL_NAME = "deepseek-chat";
async function singelChat(question){
    const reqBody={
        model: MODEL_NAME,
        // stream: true,
        temperature: 1.5,
        messages: [
            {
                role: "user",
                content: question
            }
        ],
    }


    const res=await fetch(API_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${API_KEY}`
        },
        body: JSON.stringify(reqBody)
    });


    const data=await res.json();
     console.log("完整返回数据：", JSON.stringify(data, null, 2));

    //  console.log("当前AI消息：", JSON.parse(data) );
 

}

singelChat("写一句秋天的文案?");