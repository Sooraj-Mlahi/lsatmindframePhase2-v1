$API_BASE = "http://localhost:5001"
$testUserId = "test-user-$(Get-Date -Format 'yyyyMMddHHmmss')"

Write-Host "`n🧪 Testing REI Calculation Fix`n"

# Step 1: Start session
Write-Host "Step 1: Starting LR session..."
$sessionBody = @{
    sessionType = "LR"
    userId = $testUserId
} | ConvertTo-Json

$session = Invoke-RestMethod -Uri "$API_BASE/api/session/start" -Method Post -Body $sessionBody -ContentType "application/json"
$sessionId = $session.id
Write-Host "✅ Session created: $sessionId`n"

$batchId = ""

# Step 2: Answer 20 questions
Write-Host "Step 2: Answering 20 LR questions..."
for ($i = 0; $i -lt 20; $i++) {
    # Get next question
    $question = Invoke-RestMethod -Uri "$API_BASE/api/session/$sessionId/next" -Method Get
    
    # 80% correct, 20% incorrect
    $isCorrect = $i -lt 16
    $selectedAnswer = if ($isCorrect) { $question.correctAnswer } else { if ($question.correctAnswer -eq "A") { "B" } else { "A" } }
    
    # Submit answer
    $answerBody = @{
        sessionId = $sessionId
        questionId = $question.id
        questionType = "LR"
        prediction = $selectedAnswer
        selectedAnswer = $selectedAnswer
        confidence = if ($isCorrect) { 80 } else { 40 }
        timeSpent = 90
    } | ConvertTo-Json
    
    $answerResult = Invoke-RestMethod -Uri "$API_BASE/api/session/submit-answer" -Method Post -Body $answerBody -ContentType "application/json"
    $batchId = $answerResult.batchId
    
    # Add reflection for incorrect answers
    if (-not $isCorrect) {
        $reflectionBody = @{
            sessionQuestionId = $answerResult.sessionQuestionId
            whyWrongAppealed = "The wrong answer seemed to reverse the logic but I misread the conditional."
            whyRightDidntAppeal = "I overlooked a key detail in the stimulus."
        } | ConvertTo-Json
        
        Invoke-RestMethod -Uri "$API_BASE/api/session/submit-reflection" -Method Post -Body $reflectionBody -ContentType "application/json" | Out-Null
    }
    
    if (($i + 1) % 5 -eq 0) {
        Write-Host "   Progress: $($i + 1)/20 questions answered"
    }
}
Write-Host "✅ Completed 20 questions`n"

# Step 3: Complete session
Write-Host "Step 3: Completing session..."
Invoke-RestMethod -Uri "$API_BASE/api/session/$sessionId/complete" -Method Post | Out-Null
Write-Host "✅ Session completed`n"

# Wait for async operations
Start-Sleep -Seconds 2

# Step 4: Check REI
Write-Host "Step 4: Verifying REI calculation..."
$eligibility = Invoke-RestMethod -Uri "$API_BASE/api/batch/$batchId/eligibility" -Method Get

Write-Host "`n$('=' * 60)"
Write-Host "RESULTS"
Write-Host "$('=' * 60)"
Write-Host "Batch ID: $batchId"
Write-Host "Eligible: $($eligibility.eligible)"
Write-Host "Remaining: $($eligibility.remaining)"

# Check database directly
$checkBatch = @"
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
const batch = await prisma.batch.findUnique({
    where: { id: '$batchId' },
    select: { reiScore: true, reiVersion: true, status: true }
});
console.log(JSON.stringify(batch));
await prisma.`$disconnect();
"@

$checkBatch | Out-File -FilePath "scripts/temp-check.mjs" -Encoding UTF8
$batchData = node scripts/temp-check.mjs | ConvertFrom-Json

Write-Host "`nBatch Status: $($batchData.status)"
Write-Host "REI Score: $(if ($batchData.reiScore) { $batchData.reiScore } else { 'NOT CALCULATED' })"
Write-Host "REI Version: $(if ($batchData.reiVersion) { $batchData.reiVersion } else { 'N/A' })"
Write-Host "$('=' * 60)"

if ($batchData.reiScore) {
    Write-Host "`n✅ SUCCESS! REI was calculated correctly!"
    Write-Host "   REI Score: $($batchData.reiScore)"
} else {
    Write-Host "`n❌ FAILED! REI was not calculated."
}

Remove-Item "scripts/temp-check.mjs" -ErrorAction SilentlyContinue
