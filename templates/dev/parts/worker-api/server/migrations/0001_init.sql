-- 1日に使った量。お金のかかる処理の前に、ここで先に押さえる（src/budget.js）
CREATE TABLE daily_usage (
  day TEXT PRIMARY KEY,
  used INTEGER NOT NULL CHECK (used >= 0)
);
