Step 3 — Contract updates, fresh-install bootstrap, and OpenAPI route coverage are implemented.
Validation — Backend tests: 183 passed; console production build passed; OpenAPI check covers 133 paths; fresh disposable bootstrap passed.
Smoke — The legacy runner still requires a console-method fixture; its table-driven rewrite and critical-path execution remain outstanding.
Step 4a: Removed demo business state and routed waiter orders/bills through tenant-scoped APIs; backend and console commits recorded.
Step 4b: Added tenant-scoped dashboard/report APIs and live console states; backend and console commits recorded.
Step 4c: Added platform QR tools and reconnect refetches; smoke passed 156/157, with customer rating 404 logged for Step 7.
Step A: Added tenant-bound customer session ratings, public rating visibility thresholds, and tenant-scoped admin rating history.
Validation: Backend tests passed 198/198; rating-focused suite passed 14/14; client build passed; OpenAPI covers 157 operations.
Smoke: Critical-path helper passed 157/157 after the rating endpoint fix.
