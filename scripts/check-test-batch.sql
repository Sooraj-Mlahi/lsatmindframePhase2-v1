SELECT 
    b.id as batch_id,
    b.status,
    b."reiScore",
    b."eligibleToSubmit",
    b."sectionType",
    COUNT(sq.id) as question_count,
    COUNT(sq.id) FILTER (WHERE sq."isCorrect" = true) as correct_count
FROM "Batch" b
LEFT JOIN "SessionQuestion" sq ON sq."batchId" = b.id
WHERE b.id = 'f3a82f07-f7b4-45a2-a1f2-47f0cb82ef29'
GROUP BY b.id
;
