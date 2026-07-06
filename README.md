# ULWC-RSM Prediction Platform

A static, Netlify-ready web platform for the study **Optimization of Ultra-Lightweight Concrete for Prefabricated Modular Buildings**.

## Research identity

- Student: CHUKWUEMEKA DAVID CHIDIEBERE
- Registration number: MOUAU/CIE/20/109154
- Supervisor: Engr. Dr. H. O. Ozioko
- Department: Department of Civil Engineering
- Institution: Michael Okpara University of Agriculture, Umudike
- Platform developer: Eze Emmanuel Ebube
- Developer contact: emmanueleube450@gmail.com

## What the platform includes

- 28-day compressive-strength prediction using the fitted quadratic RSM equation.
- Automatic conversion from physical factor values to coded variables A, B, C and D.
- Domain validation against the CCD limits.
- Nearest observed experimental run comparison.
- Interactive two-factor response-surface heatmap.
- Model adequacy statistics, parity visualization and ANOVA F-statistic ranking.
- Five-fold cross-validation summary.
- Global optimum and 95% high-strength sweet-spot window.
- Confirmation-mixture results.
- Searchable and sortable 30-run dataset explorer with CSV export.

## Deploy on Netlify

### Option 1: Drag and drop
1. Zip the contents of this folder, or drag the folder itself into Netlify Drop.
2. Netlify will serve `index.html` directly. No build command is required.

### Option 2: Git deployment
1. Commit this folder to a Git repository.
2. Connect the repository to Netlify.
3. Leave the build command empty.
4. Set the publish directory to `.` if Netlify does not detect `netlify.toml` automatically.

## Model governance

The predictor is valid only inside the study factor bounds:

- w/b: 0.28 to 0.38
- LWA volume: 35% to 55%
- SCM replacement: 15% to 35%
- SP dosage: 0.60% to 1.40% of binder

The web platform is a research decision-support tool. Predictions do not replace laboratory confirmation, production quality control, durability acceptance testing or structural design verification.
