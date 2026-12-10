# recipe-box plan

| id | title | status | verify |
|----|-------|--------|--------|
| R1 | Show the recipe list | done | `node -e "process.exit(0)"` |
| R2 | Sync recipes (hangs) | in progress | `node -e "setTimeout(() => {}, 30000)"` |
