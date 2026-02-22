#!/usr/bin/env node

/**
 * Automated REI Test - Answers 20 questions and monitors server logs
 */

const axios = require('axios');

const API_BASE = 'http://localhost:5001';

async function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function automatedREITest() {
    console.log('\n' + '='.repeat(80));
    console.log('🤖 AUTOMATED REI CALCULATION TEST');
    console.log('='.repeat(80));
    console.log('This will answer 20 questions and complete the session automatically\n');

    const userId = 'auto-test-' + Date.now();
    let sessionId, batchId;

    try {
        // Step 1: Start session
        console.log('📍 Step 1: Starting LR session...');
        const sessionResponse = await axios.post(`${API_BASE}/api/session/start`, {
            sessionType: 'LR',
            userId
        });
        sessionId = sessionResponse.data.id;
        console.log(`✅ Session ID: ${sessionId}\n`);

        // Step 2: Answer 20 questions one by one
        console.log('📍 Step 2: Answering 20 questions...');
        console.log('(This simulates real user interaction with delays)\n');

        for (let i = 0; i < 20; i++) {
            // Get next question
            const questionResponse = await axios.get(
                `${API_BASE}/api/session/${sessionId}/next`
            );
            const question = questionResponse.data;

            if (!question) {
                console.log(`\n❌ No more questions available after ${i} questions`);
                break;
            }

            // 80% accuracy: 16 correct, 4 incorrect
            const isCorrect = i < 16;
            const selectedAnswer = isCorrect ? question.correctAnswer :
                (question.correctAnswer === 'A' ? 'B' : 'A');

            // Submit answer
            const answerResponse = await axios.post(
                `${API_BASE}/api/session/submit-answer`,
                {
                    sessionId,
                    questionId: question.id,
                    questionType: 'LR',
                    prediction: selectedAnswer,
                    selectedAnswer,
                    confidence: isCorrect ? 75 : 40,
                    timeSpent: 90
                }
            );

            batchId = answerResponse.data.batchId;

            // For incorrect answers, add reflection
            if (!isCorrect) {
                await axios.post(`${API_BASE}/api/session/submit-reflection`, {
                    sessionQuestionId: answerResponse.data.sessionQuestionId,
                    whyWrongAppealed: 'I misread the conditional statement and thought the logic was reversed.',
                    whyRightDidntAppeal: 'The correct answer seemed too obvious.'
                });
            }

            // Show progress
            const result = isCorrect ? '✓' : '✗';
            process.stdout.write(`  Q${i + 1}: ${result} `);
            if ((i + 1) % 10 === 0) console.log('');

            // Small delay to simulate real usage
            await sleep(100);
        }

        console.log('\n\n✅ Answered 20 questions');
        console.log(`✅ Batch ID: ${batchId}\n`);

        // Step 3: Complete session
        console.log('📍 Step 3: Completing session...');
        console.log('⚠️  WATCH THE SERVER LOGS ABOVE for [Session Complete] messages\n');

        await axios.post(`${API_BASE}/api/session/${sessionId}/complete`);
        console.log('✅ Session completion request sent\n');

        // Wait for async processing
        console.log('⏳ Waiting 2 seconds for REI calculation...\n');
        await sleep(2000);

        // Step 4: Check if REI was calculated
        console.log('📍 Step 4: Checking results...\n');

        // Check batch eligibility
        const eligibilityResponse = await axios.get(
            `${API_BASE}/api/batch/${batchId}/eligibility`
        );
        console.log('Batch Eligibility:');
        console.log(`  Eligible: ${eligibilityResponse.data.eligible}`);
        console.log(`  Remaining: ${eligibilityResponse.data.remaining || 0}`);

        // Check dashboard
        const dashboardResponse = await axios.get(
            `${API_BASE}/api/dashboard/metrics`,
            { params: { userId } }
        );

        console.log('\nDashboard Metrics:');
        console.log(`  REI Score: ${dashboardResponse.data.rei || 'null'}`);
        console.log(`  Accuracy: ${dashboardResponse.data.accuracy}%`);
        console.log(`  LR Accuracy: ${dashboardResponse.data.lrAccuracy}%`);

        // Final verdict
        console.log('\n' + '='.repeat(80));
        if (dashboardResponse.data.rei !== null && dashboardResponse.data.rei !== undefined) {
            console.log('✅ ✅ ✅  SUCCESS! REI WAS CALCULATED  ✅ ✅ ✅');
            console.log(`\n🎯 REI Score: ${dashboardResponse.data.rei}`);
            console.log('\n✨ The frontend will now display the REI correctly!');
        } else {
            console.log('❌ ❌ ❌  FAILURE - REI NOT CALCULATED  ❌ ❌ ❌');
            console.log('\n❗ Check the server logs above for errors');
            console.log('Look for [Session Complete] log messages to see where it failed');
        }
        console.log('='.repeat(80) + '\n');

    } catch (error) {
        console.error('\n❌ Test failed with error:');
        console.error(error.response?.data || error.message);
        if (error.response?.status) {
            console.error(`Status: ${error.response.status}`);
        }
        process.exit(1);
    }
}

automatedREITest();
