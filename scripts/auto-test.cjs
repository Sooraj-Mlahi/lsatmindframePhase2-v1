const axios = require('axios');

const API_BASE = 'http://localhost:5001';

async function testREI() {
    console.log('\n🤖 Automated REI Test Starting...\n');

    const userId = 'autotest-' + Date.now();

    try {
        // Start session
        console.log('1. Starting session...');
        const sessionResp = await axios.post(`${API_BASE}/api/session/start`, {
            sessionType: 'LR',
            userId: userId
        });
        const sessionId = sessionResp.data.id;
        console.log(`   ✓ Session: ${sessionId}`);

        let batchId;
        console.log('\n2. Answering 20 questions...');

        for (let i = 0; i < 20; i++) {
            const qResp = await axios.get(`${API_BASE}/api/session/${sessionId}/next`);
            const question = qResp.data;

            const isCorrect = i < 16;
            const answer = isCorrect ? question.correctAnswer :
                (question.correctAnswer === 'A' ? 'B' : 'A');

            const aResp = await axios.post(`${API_BASE}/api/session/submit-answer`, {
                sessionId: sessionId,
                questionId: question.id,
                questionType: 'LR',
                prediction: answer,
                selectedAnswer: answer,
                confidence: isCorrect ? 75 : 40,
                timeSpent: 90
            });

            batchId = aResp.data.batchId;

            if (!isCorrect) {
                await axios.post(`${API_BASE}/api/session/submit-reflection`, {
                    sessionQuestionId: aResp.data.sessionQuestionId,
                    whyWrongAppealed: 'Misinterpreted the logic',
                    whyRightDidntAppeal: 'Seemed too obvious'
                });
            }

            process.stdout.write(isCorrect ? '✓' : '✗');
            if ((i + 1) % 10 === 0) console.log(' ' + (i + 1));
        }

        console.log('\n   ✓ All 20 questions answered');
        console.log(`   ✓ Batch ID: ${batchId}`);

        // Complete session        
        console.log('\n3. Completing session...');
        console.log('   ⚠️  CHECK SERVER LOGS for [Session Complete] messages\n');
        await axios.post(`${API_BASE}/api/session/${sessionId}/complete`);
        console.log('   ✓ Completion request sent');

        // Wait for processing
        console.log('\n4. Waiting 2 seconds for REI calculation...');
        await new Promise(r => setTimeout(r, 2000));

        // Check results
        console.log('\n5. Checking results...\n');
        const dashResp = await axios.get(`${API_BASE}/api/dashboard/metrics`, {
            params: { userId: userId }
        });

        console.log('='.repeat(60));
        console.log('RESULTS:');
        console.log('='.repeat(60));
        console.log(`REI Score: ${dashResp.data.rei !== null ? dashResp.data.rei : 'NULL'}`);
        console.log(`Accuracy: ${dashResp.data.accuracy}%`);
        console.log(`LR Accuracy: ${dashResp.data.lrAccuracy}%`);
        console.log('='.repeat(60));

        if (dashResp.data.rei !== null && dashResp.data.rei !== undefined) {
            console.log('\n✅ SUCCESS! REI was calculated and will display on frontend!\n');
        } else {
            console.log('\n❌ FAILED! REI is still null - check server logs above\n');
            process.exit(1);
        }

    } catch (error) {
        console.error('\n❌ Error:', error.response?.data || error.message);
        process.exit(1);
    }
}

testREI();
