const axios = require('axios');
const crypto = require('crypto');

// Configuration
const BASE_URL = 'http://localhost:5001';
const USER_ID = crypto.randomUUID();

async function runLRTest() {
    console.log('\n--- 🧠 STARTING LR TEST CYCLE ---');
    console.log('User ID:', USER_ID);

    try {
        // 1. Start Session
        const startResponse = await axios.post(`${BASE_URL}/api/session/start`, {
            sessionType: 'LR',
            userId: USER_ID
        });
        const sessionId = startResponse.data.id;
        console.log('Session ID:', sessionId);

        // 2. Answer 20 questions
        console.log('Answering 20 questions (16 correct, 4 incorrect with multi-signal reflections for tagging)...');
        let sessionQuestionIds = [];
        let batchId;

        // Multi-signal reflections to ensure confidence > 0.55
        const reflections = [
            'I reversed the relationship and got the logic backward.',
            'The answer choice was out of scope and never discussed in the text.',
            'I confused necessity with sufficiency and treated it as required.',
            'There was a distortion of the conclusion that was inaccurate.'
        ];

        for (let i = 0; i < 20; i++) {
            const nextQ = await axios.get(`${BASE_URL}/api/session/${sessionId}/next`);
            const question = nextQ.data;

            const isCorrect = i < 16;
            const answer = isCorrect ? question.correctAnswer : (question.correctAnswer === 'A' ? 'B' : 'A');

            const submitResponse = await axios.post(`${BASE_URL}/api/session/submit-answer`, {
                sessionId,
                questionId: question.id,
                questionType: 'LR',
                prediction: answer,
                selectedAnswer: answer,
                confidence: isCorrect ? 4 : 2,
                timeSpent: 90
            });

            if (!batchId) batchId = submitResponse.data.batchId;

            if (!isCorrect) {
                const reflResponse = await axios.post(`${BASE_URL}/api/session/submit-reflection`, {
                    sessionQuestionId: submitResponse.data.sessionQuestionId,
                    whyWrongAppealed: reflections[i - 16],
                    whyRightDidntAppeal: 'It seemed plausible',
                    actionToTake: 'Identify indicators better'
                });
                process.stdout.write('✗');
            } else {
                process.stdout.write('✓');
            }
        }
        console.log('\nPrimary Batch ID:', batchId);

        // 3. Complete Session
        console.log('Completing session...');
        await axios.post(`${BASE_URL}/api/session/${sessionId}/complete`);

        // Wait for background processing
        console.log('Waiting for REI and Tagging...');
        await new Promise(r => setTimeout(r, 6000));

        // 4. Verify Dashboard Metrics
        console.log('\n📊 Checking Dashboard Metrics...');
        const metricsResponse = await axios.get(`${BASE_URL}/api/dashboard/metrics?userId=${USER_ID}`);
        const m = metricsResponse.data;
        console.log('REI Score:', m.rei);
        console.log('LR Accuracy:', m.lrAccuracy + '%');
        console.log('Decision Skills:', m.skillMetrics?.decisionSkills);

        if (m.rei === null) throw new Error('REI is still NULL!');

        // 5. Trigger Pattern Mining
        console.log('\n🔍 Triggering Pattern Mining for Batch:', batchId);
        try {
            const patternResponse = await axios.post(`${BASE_URL}/api/pattern-mine`, { batchId });
            console.log('✅ Pattern Report generated:');
            console.log(JSON.stringify(patternResponse.data, null, 2));
        } catch (error) {
            console.error('\n❌ Pattern Mining Step Failed!');
            if (error.response) {
                console.error('Status:', error.response.status);
                console.error('Data:', JSON.stringify(error.response.data, null, 2));
            } else {
                console.error('Error:', error.message);
            }
            throw error;
        }

        console.log('\n✅ LR TEST CYCLE COMPLETE');
        return batchId;

    } catch (error) {
        console.error('\n❌ LR TEST FAILED:', error.response?.data || error.message);
        throw error;
    }
}

async function main() {
    try {
        console.log('========================================');
        console.log('PHASE 2 E2E VERIFICATION SUITE (PATTERNS)');
        console.log('========================================');

        await runLRTest();

        console.log('\n========================================');
        console.log('✨ PATTERN VERIFICATION PASSED! ✨');
        console.log('========================================');
    } catch (e) {
        process.exit(1);
    }
}

main();
