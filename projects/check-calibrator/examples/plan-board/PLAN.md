# recipe-box plan

| id | title | status | verify |
|----|-------|--------|--------|
| slug | Recipe titles become URL slugs | done | node --test test/slugify.test.mjs |
| weak | (the same feature, checked by a weak test) | done | node --test test-weak/slugify.test.mjs |

Before trusting a "verify" column, calibrate it:

    node ../../bin/calibrate.mjs calibrate.config.mjs        # the strong test: trusted (exit 0)
    node ../../bin/calibrate.mjs calibrate.weak.config.mjs   # the weak test: blind (exit 1)
