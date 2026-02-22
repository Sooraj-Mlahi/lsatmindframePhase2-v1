SELECT 
    id,
    "userId",
    "sectionType",
    "batchNumber",
    status,
    "reiScore",
    "reiVersion",
    "eligibleToSubmit",
    "closedAt",
    "createdAt"
FROM "Batch"
WHERE status = 'CLOSED' AND "reiScore" IS NOT NULL
ORDER BY "closedAt" DESC
LIMIT 5;
