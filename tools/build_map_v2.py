#!/usr/bin/env python3
"""Build map.json (v2) from map-v1.json: same items and sources, regrouped ideas, roads and prerequisite edges.

Usage: python3 -I tools/build_map_v2.py   (writes map.json and tools/map-v2-changes.json)

Every change is listed below with its reason, so the diff can be judged line by line.
- IDEAS: the whole v2 idea list. needs = hard (gates a read and a path), helps = helpful (shown as a suggestion only).
- ALIASES: merged ideas. The old id is kept in `idea_aliases` so old links still resolve.
- ROADS / ITEM_EDITS: road names, item moves and item covers/needs/role/order fixes.
Hard edges are reduced transitively at the end (an edge A->C is dropped when A->B->C already holds).
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
V1 = json.loads((ROOT / "map-v1.json").read_text(encoding="utf-8"))

# ---------------------------------------------------------------- ideas
# id: (name, def, needs (hard), helps (helpful))
IDEAS = {
    # classical ML
    "supervised-learning": ("Supervised learning", "Learning a rule from examples that come with the right answer.", [], []),
    "train-test-split": ("Train, validation and test sets", "Keeping data the model never saw, to tune on one part and judge on another.", ["supervised-learning"], []),
    "overfitting": ("Overfitting", "A model that memorises its training data and does worse on new data.", ["train-test-split"], []),
    "bias-variance": ("Bias and variance", "Error from a model too simple to fit versus error from one too sensitive to the sample.", ["overfitting"], []),
    "cross-validation": ("Cross-validation", "Rotating which part of the data is held out, to get a steadier estimate of error.", ["train-test-split"], ["overfitting"]),
    "loss-functions": ("Loss functions", "One number that says how wrong a prediction is, which training tries to make small.", ["supervised-learning"], []),
    "gradient-descent": ("Gradient descent", "Lowering the loss by stepping the parameters downhill, a small step at a time.", ["loss-functions"], ["derivative"]),
    "linear-regression": ("Linear regression", "Fitting a straight line (or plane) that makes the squared error smallest.", ["loss-functions"], []),
    "logistic-regression": ("Logistic regression", "A linear model squeezed into a probability, used to classify.", ["linear-regression"], ["probability-basics"]),
    "regularisation": ("Regularisation (L1, L2)", "A penalty on large weights that trades a little fit for less overfitting.", ["overfitting", "linear-regression"], []),
    "knn": ("k-nearest neighbours", "Predicting from the k most similar training examples.", ["supervised-learning"], []),
    "decision-tree": ("Decision trees", "A flowchart of yes/no questions on the features, learned from data.", ["supervised-learning"], []),
    "entropy": ("Entropy", "How surprised you expect to be by an outcome; a measure of uncertainty.", ["probability-basics"], []),
    "information-gain": ("Information gain", "How much a split lowers entropy; one way a tree picks its question.", ["entropy", "decision-tree"], []),
    "gini": ("Gini impurity", "Chance of mislabelling a random example in a node; another split score for trees.", ["decision-tree"], ["probability-basics"]),
    "pruning": ("Pruning and tree size limits", "Cutting a tree back, or stopping it early, so it does not memorise noise.", ["decision-tree", "overfitting"], []),
    "regression-tree": ("Regression trees", "A tree whose leaves hold numbers, with splits chosen to cut squared error.", ["decision-tree"], ["loss-functions"]),
    "bagging": ("Bagging", "Training many models on resampled data and averaging them to cut variance.", ["bias-variance"], ["decision-tree", "bootstrap"]),
    "random-forest": ("Random forests", "Bagged decision trees that also pick from a random subset of features at each split.", ["bagging", "decision-tree"], []),
    "classification-metrics": ("Confusion matrix, precision, recall and F1", "Counting right and wrong calls per class, and why accuracy misleads when one class is rare.", ["supervised-learning"], ["train-test-split"]),
    "double-descent": ("Double descent", "Test error that falls again once a model is big enough to fit the data exactly.", ["bias-variance"], []),
    "pca": ("Principal component analysis (PCA)", "Rotating data onto the few directions where it varies most.", ["vectors", "expectation-variance"], ["eigenvectors"]),
    "clustering": ("Clustering (k-means, DBSCAN)", "Grouping rows that are close to each other, with no labels given.", [], []),
    "data-leakage": ("Data leakage", "Information from the answer or the future sneaking into the features.", ["train-test-split"], []),
    "roc-auc": ("ROC curve and AUC", "How a classifier trades true for false positives as its threshold moves.", ["classification-metrics"], []),
    # probability and statistics
    "probability-basics": ("Probability basics", "Outcomes, events and how likely they are, from counting and coin flips.", [], []),
    "conditional-probability": ("Conditional probability", "How likely A is once you know B happened.", ["probability-basics"], []),
    "bayes-theorem": ("Bayes' theorem", "Turning P(evidence | cause) into P(cause | evidence).", ["conditional-probability"], []),
    "expectation-variance": ("Expectation and variance", "The long-run average of a random quantity and how far it spreads.", ["probability-basics"], []),
    "distributions": ("Common distributions", "The usual shapes of chance (binomial, normal, Poisson) and their parameters.", ["expectation-variance"], ["pdf-density"]),
    "clt": ("Central limit theorem", "Averages of many draws look normal, whatever the draws looked like.", ["distributions"], []),
    "mle": ("Maximum likelihood", "Choosing the parameters that make the observed data most probable.", ["distributions"], []),
    "confidence-intervals": ("Confidence intervals", "A range built so that it catches the true value in, say, 95% of repeats.", ["clt"], []),
    "hypothesis-testing": ("Hypothesis tests and p-values", "How surprising the data would be if there were no effect.", ["distributions"], ["clt", "confidence-intervals"]),
    "kl-divergence": ("Cross-entropy and KL divergence", "How many extra bits you pay for using the wrong distribution.", ["entropy"], []),
    "bayesian-inference": ("Bayesian inference", "Starting from a prior and updating it with data into a posterior.", ["bayes-theorem", "distributions"], []),
    "calibration": ("Calibration", "Whether a model's 70% predictions come true about 70% of the time.", ["probability-basics", "supervised-learning"], ["classification-metrics", "logistic-regression"]),
    "conformal-prediction": ("Conformal prediction", "Turning held-out errors into prediction sets with a guaranteed hit rate.", ["train-test-split", "probability-basics"], ["calibration", "cross-validation", "confidence-intervals"]),
    # forecasting
    "time-series-basics": ("Time series basics", "Data in time order: trend, seasonality and plotting before modelling.", [], []),
    "autocorrelation": ("Autocorrelation and stationarity", "How a series correlates with its own past, and when its behaviour stays stable.", ["time-series-basics", "expectation-variance"], []),
    "baseline-forecasts": ("Baseline forecasts", "Naive, seasonal naive, mean and drift: the forecasts every model must beat.", ["time-series-basics"], []),
    "ts-cross-validation": ("Backtesting (time-series CV)", "Re-forecasting from many past cut-off points, never peeking ahead.", ["time-series-basics", "train-test-split"], ["cross-validation", "forecast-accuracy-metrics"]),
    "exponential-smoothing": ("Exponential smoothing", "Forecasts that weight recent observations more, with optional trend and season.", ["baseline-forecasts"], []),
    "arima": ("ARIMA", "Forecasting from the series' own lags and past errors, after differencing.", ["autocorrelation"], []),
    "probabilistic-forecasts": ("Probabilistic forecasts and quantile loss", "Forecasting a spread of outcomes, scored by quantile loss or CRPS.", ["distributions", "baseline-forecasts"], ["loss-functions"]),
    "returns-volatility": ("Returns and volatility", "Price changes as percentages, and how much they swing.", ["time-series-basics", "expectation-variance"], []),
    "garch": ("GARCH", "A model where today's volatility depends on yesterday's shocks and volatility.", ["returns-volatility", "autocorrelation"], ["stylised-facts"]),
    "global-models": ("One ML model for many series", "Training one regression model (often boosted trees) on lags from many series at once.", ["time-series-basics", "supervised-learning"], ["gradient-boosting", "baseline-forecasts"]),
    "ts-foundation-models": ("Time-series foundation models", "One pretrained model that forecasts a new series with no training on it.", ["pretraining", "time-series-basics"], ["global-models", "probabilistic-forecasts", "in-context-learning"]),
    # gradient boosting
    "boosting": ("Boosting", "Adding weak models one after another, each fixing what the last ones got wrong.", ["decision-tree"], ["bias-variance"]),
    "gradient-boosting": ("Gradient boosting", "Boosting where each new tree is fitted to the residuals (the loss's gradient).", ["boosting", "regression-tree"], ["gradient-descent"]),
    "xgboost": ("XGBoost", "Gradient boosting with a regularised objective and fast, scalable tree building.", ["gradient-boosting", "regularisation"], []),
    "lightgbm": ("LightGBM", "Gradient boosting with histogram splits and leaf-wise growth, built for speed.", ["gradient-boosting"], ["histogram-splits"]),
    "catboost": ("CatBoost and categorical features", "Gradient boosting that encodes categories with ordered target statistics.", ["gradient-boosting", "target-encoding"], []),
    "shap": ("SHAP explanations", "Splitting one prediction into each feature's fair share (Shapley values).", ["supervised-learning"], ["feature-importance", "gradient-boosting", "linear-regression"]),
    "hyperparameter-tuning": ("Hyperparameter tuning", "Choosing settings like depth or learning rate by scoring them on held-out data.", ["cross-validation"], []),
    "histogram-splits": ("Histogram-based split finding", "Bucketing feature values so a tree checks a few hundred splits, not millions.", ["gradient-boosting"], []),
    "target-encoding": ("Target statistics for categories", "Replacing a category by the average target seen for it, without leaking the answer.", ["supervised-learning", "overfitting"], ["data-leakage"]),
    "end-cut-preference": ("End-cut preference in trees", "Why squared-error splits like to chop off a few extreme rows.", ["regression-tree"], []),
    "feature-importance": ("Feature importance (impurity vs permutation)", "Ranking features by how much the model relies on them, and why the default can mislead.", ["random-forest"], []),
    "shrinkage-subsampling": ("Shrinkage and subsampling in boosting", "Small learning rates and random row samples that keep boosting from overfitting.", ["gradient-boosting"], ["regularisation"]),
    "oob-error": ("Out-of-bag error", "Scoring each tree on the rows its bootstrap sample left out: a free validation set.", ["bagging"], ["random-forest"]),
    # deep learning and LLMs
    "neural-net-basics": ("Neural network basics", "Layers of weighted sums and simple non-linear functions, stacked.", ["supervised-learning"], ["gradient-descent", "matrix-transform"]),
    "embeddings": ("Embeddings", "Learned vectors where similar things end up close together.", ["neural-net-basics"], ["vectors"]),
    "attention": ("Attention", "Each token builds its new meaning as a weighted mix of the other tokens.", ["embeddings"], []),
    "transformer": ("Transformers", "Stacks of attention and small MLP blocks: the architecture behind LLMs.", ["attention"], ["tokenization"]),
    "language-model": ("Language model", "A model that gives the probability of the next token given the ones before.", ["probability-basics"], ["neural-net-basics", "backprop"]),
    "pretraining": ("Pre-training", "Training a large model on a huge generic corpus before any specific task.", ["transformer", "language-model"], []),
    "in-context-learning": ("In-context learning", "A pretrained model picking up a task from examples placed in its input, with no weight update.", ["transformer"], ["pretraining"]),
    "tokenization": ("Tokenization", "Cutting text into the pieces (tokens) a model reads, for example with BPE.", [], ["language-model"]),
    "rnn": ("Recurrent networks and LSTMs", "Networks that read a sequence one step at a time, carrying a memory.", ["neural-net-basics"], []),
    "training-debugging": ("Training debugging", "A routine for finding why a network will not train: overfit one batch first, then scale.", ["neural-net-basics"], ["overfitting", "training-loop"]),
    # tabular foundation models
    "tabular-dl": ("Deep learning on tables (and why trees often win)", "Neural networks on rows and columns, and the benchmarks where boosted trees still beat them.", ["neural-net-basics", "gradient-boosting"], []),
    "tabular-foundation-models": ("Tabular foundation models", "A transformer pretrained on made-up tables that predicts a new table in one forward pass.", ["in-context-learning"], ["bayesian-inference", "tabular-dl", "pretraining"]),
    "posterior-predictive": ("Predictive posterior (a whole spread of answers, not one number)", "The distribution of a new outcome after averaging over what the parameters could be.", ["bayesian-inference"], []),
    "nll-scoring": ("Negative log-likelihood as a score", "Scoring a predicted distribution by how probable it made what actually happened.", ["mle"], []),
    "epistemic-aleatoric": ("Epistemic and aleatoric uncertainty", "Not knowing enough (shrinks with data) versus noise in the world (does not).", ["distributions"], ["bayesian-inference"]),
    "gaussian-process": ("Gaussian processes", "A distribution over functions; predictions come with error bars, at a cost cubic in rows.", ["distributions", "conditional-probability"], ["linear-regression"]),
    "copula": ("Copulas", "Joining separate marginal distributions with a chosen dependence between them.", ["distributions"], []),
    "elo-rating": ("Elo ratings", "Ranking players from pairwise wins, with a logistic win probability.", ["probability-basics"], ["logistic-regression"]),
    "active-learning": ("Active learning", "Letting the model choose which unlabelled rows to label next.", ["supervised-learning"], []),
    "ate": ("Average treatment effect", "The average difference an intervention makes, compared with no intervention.", ["expectation-variance"], []),
    "epistemic-tfm": ("Epistemic tabular foundation models (EpICL)", "Tabular foundation models that also say how unsure they are because data is missing.", ["tabular-foundation-models", "posterior-predictive", "epistemic-aleatoric"], ["gaussian-process"]),
    # fine-tuning and newer LLM pieces (side road)
    "transfer-learning": ("Transfer learning", "Reusing what a pretrained model learned for a new task.", ["pretraining"], []),
    "fine-tuning": ("Fine-tuning", "Training a pretrained model a little more on your own task data.", ["transfer-learning"], []),
    "low-rank": ("Low-rank matrices", "A big matrix written as the product of two thin ones (as in SVD).", ["matrix-multiplication"], []),
    "adapters": ("Adapters", "Small trainable layers slotted into a frozen model.", ["fine-tuning"], []),
    "lora": ("LoRA", "Fine-tuning only a low-rank update to each weight matrix.", ["fine-tuning", "low-rank"], []),
    "quantisation": ("Quantisation", "Storing weights in fewer bits (8, 4) to save memory, as in QLoRA.", ["neural-net-basics"], ["lora"]),
    "multi-task": ("Multi-task learning", "One network trained on several tasks at once, sharing what it learns.", ["neural-net-basics"], ["fine-tuning"]),
    "distillation": ("Distillation", "Training a small student model to copy a big teacher's outputs.", ["neural-net-basics"], ["kl-divergence", "fine-tuning"]),
    "kv-cache": ("KV cache", "Keeping past keys and values so each new token does not redo the whole sequence.", ["transformer"], []),
    "sparse-attention": ("Sparse attention", "Attending to a chosen subset of tokens to cut attention's quadratic cost.", ["attention"], ["transformer"]),
    "mixture-of-experts": ("Mixture of experts", "Many feed-forward blocks with a router that sends each token to a few.", ["transformer"], []),
    "state-space-models": ("State-space models (Mamba)", "Recurrent-style sequence models that scale linearly with length.", ["rnn"], ["transformer"]),
    "diffusion-models": ("Diffusion models", "Generating by learning to undo noise, step by step.", ["probability-basics", "neural-net-basics"], []),
    "diffusion-lm": ("Diffusion language models", "Language models that fill in masked text over several denoising steps instead of left to right.", ["diffusion-models", "transformer"], ["language-model"]),
    "dora": ("DoRA (weight-decomposed LoRA)", "LoRA that adapts a weight's direction and size separately.", ["lora"], []),
    "rope": ("Rotary position embeddings", "Encoding position by rotating query and key vectors.", ["attention"], []),
    "long-context": ("Long-context extension", "Stretching a model's context window (RoPE scaling, cache tricks).", ["kv-cache", "rope"], []),
    "llm-agents": ("LLM agents", "An LLM that plans, calls tools and acts over several steps.", ["pretraining"], []),
    # trees, extra
    "eigenvectors": ("Eigenvectors and variance directions", "Directions a matrix only stretches; for data, the directions of most variance.", ["matrix-transform"], []),
    "tsne": ("t-SNE and non-linear embeddings", "Squashing high-dimensional data to 2D while keeping neighbours together.", [], ["pca"]),
    "random-walk": ("Random walks (why prices are hard to forecast)", "A series whose next step is pure noise, so the best forecast is the last value.", ["time-series-basics", "expectation-variance"], []),
    "residual-diagnostics": ("Residual diagnostics", "Checking a forecast's leftover errors look like white noise.", ["baseline-forecasts", "autocorrelation"], []),
    "forecast-accuracy-metrics": ("Forecast accuracy metrics (MAE, MASE, MAPE)", "Scoring point forecasts on held-out time, and when each score misleads.", ["baseline-forecasts", "train-test-split"], []),
    "stylised-facts": ("Stylised facts of returns (fat tails, clustering)", "Patterns almost every return series shows: fat tails and volatility clustering.", ["returns-volatility", "autocorrelation"], ["distributions"]),
    "bootstrap": ("The bootstrap", "Resampling your own data to see how much an estimate would vary.", ["expectation-variance"], ["confidence-intervals"]),
    "power-sample-size": ("Power and sample size", "How many rows a test needs to reliably catch an effect of a given size.", ["hypothesis-testing"], []),
    "ab-testing": ("A/B testing pitfalls", "Running a randomised experiment without peeking, p-hacking or a wrong sample size.", ["power-sample-size"], []),
    "mutual-information": ("Mutual information", "How much knowing one variable tells you about another.", ["entropy"], ["kl-divergence"]),
    "choosing-a-test": ("Choosing a statistical test and what it assumes", "Matching the test to the data and question, and checking its assumptions.", ["hypothesis-testing"], []),
    "permutation-test": ("Permutation tests (simulate the world with no effect)", "Shuffling labels to see what differences chance alone produces.", ["hypothesis-testing"], []),
    "anova": ("ANOVA and its rank-based cousins", "Testing whether several group means differ, and rank versions when data is not normal.", ["hypothesis-testing"], ["choosing-a-test"]),
    "simpsons-paradox": ("Simpson's paradox", "A trend in every group that reverses when the groups are pooled.", ["conditional-probability"], []),
    "variance-reduction": ("Variance reduction (CUPED)", "Using pre-experiment data to shrink noise so tests need fewer users.", ["power-sample-size"], ["linear-regression"]),
    "explain-plainly": ("Explaining statistics to someone who is not technical", "Saying what a p-value or interval does and does not mean, in plain words.", ["hypothesis-testing", "confidence-intervals"], []),
    # ML systems
    "ml-platform": ("ML platform", "Shared company tooling for data, training, deployment and monitoring of models.", ["supervised-learning"], []),
    "feature-store": ("Feature store", "One place that computes features and serves the same values to training and live models.", ["supervised-learning"], ["ml-platform"]),
    "training-serving-skew": ("Training-serving skew", "A model seeing different feature values live than it saw in training.", ["supervised-learning"], ["feature-store"]),
    "model-serving": ("Model serving", "Putting a trained model behind an interface that answers prediction requests.", ["supervised-learning"], ["ml-platform", "web-frameworks"]),
    "data-ingestion": ("Data ingestion for training", "Moving and preparing large volumes of data to feed training jobs.", [], []),
    "distributed-data-processing": ("Distributed data processing", "Splitting data work across many machines (Spark, Ray).", ["data-ingestion"], []),
    "batch-vs-streaming": ("Batch versus streaming", "Processing data in scheduled chunks versus event by event as it arrives.", [], []),
    "online-inference": ("Online inference", "Predicting per request, in milliseconds, instead of precomputing in batch.", ["batch-vs-streaming"], ["model-serving"]),
    "continual-learning": ("Continual learning", "Updating a deployed model often with fresh data.", ["supervised-learning"], ["online-inference"]),
    "key-value-store": ("Key-value store", "A database that looks up a value by its key very fast (Redis).", [], ["feature-store"]),
    "workflow-orchestration": ("Workflow orchestration", "Running pipeline steps in order, on schedule, with retries (Airflow, Metaflow).", [], ["ml-platform"]),
    "web-data-curation": ("Web data curation (filtering and deduplication)", "Cleaning and deduplicating crawled web text for training.", ["data-ingestion"], ["pretraining"]),
    "retrieval": ("Retrieval", "Finding the most relevant items for a query, often by embedding similarity.", ["embeddings"], []),
    "reranking": ("Reranking", "Re-scoring a short list of retrieved items with a slower, better model.", ["retrieval"], []),
    "recsys-two-stage": ("Recommender layout: candidate generation then ranking", "A cheap step picks hundreds of candidates, a richer model ranks them.", ["retrieval"], ["reranking"]),
    "ml-technical-debt": ("ML technical debt", "The hidden upkeep costs ML adds to a system: glue code, entanglement, feedback loops.", ["supervised-learning"], ["training-serving-skew", "ml-platform"]),
    # more classical ML
    "svm": ("Support vector machine", "A linear classifier that maximises the margin between classes.", ["logistic-regression"], ["regularisation"]),
    "naive-bayes": ("Naive Bayes", "Classifying with Bayes' theorem, assuming features are independent given the class.", ["bayes-theorem", "supervised-learning"], []),
    "choosing-k": ("Choosing and checking the number of clusters", "Elbow, silhouette and other checks on how many clusters there are.", ["clustering"], []),
    "outlier-detection": ("Outlier detection (z-score and modified z-score)", "Flagging points far from the rest, by standard or robust scores.", ["expectation-variance"], ["descriptive-stats"]),
    "isolation-forest": ("Isolation forest", "Finding outliers as the points random trees isolate in few splits.", ["decision-tree", "outlier-detection"], ["random-forest"]),
    "semi-supervised": ("Semi-supervised learning (self-training)", "Using a few labels plus many unlabelled rows, for example by labelling confident guesses.", ["supervised-learning"], []),
    "rl-kinds": ("Kinds of reinforcement learning (model-based, policy optimisation, Q-learning)", "The main families of learning from reward by trial and error.", [], ["supervised-learning", "neural-net-basics"]),
    "descriptive-stats": ("Summarising a dataset (centre and spread)", "Mean, median, mode, spread: which to use when.", [], []),
    "psi": ("Population stability index (drift)", "A score for how much a feature's distribution has shifted between two periods.", ["distributions"], ["kl-divergence"]),
    "psi-thresholds": ("What the PSI cut-offs rest on", "Where the 0.1 and 0.25 rules of thumb come from, and noise at small samples.", ["psi", "hypothesis-testing"], []),
    "regression-coefficients": ("Reading regression coefficients", "What a coefficient, its standard error and its p-value say, holding others fixed.", ["linear-regression", "hypothesis-testing"], []),
    "sequential-bayes": ("Updating a belief batch by batch", "Today's posterior becomes tomorrow's prior.", ["bayesian-inference"], []),
    "srm": ("Sample ratio mismatch (was the A/B split fair)", "Checking the groups got the share of users they were meant to.", ["ab-testing"], []),
    "diff-in-diff": ("Difference-in-differences (did the change cause it)", "Comparing before/after changes between a treated and an untreated group.", ["ate"], ["ab-testing", "linear-regression"]),
    # tensors and autograd
    "autograd": ("Autograd", "Recording operations as a graph so derivatives come out automatically.", ["backprop"], ["tensor-ops"]),
    "backprop": ("Backprop", "Passing the loss's gradient backwards through a network with the chain rule.", ["chain-rule", "gradient-descent"], ["neural-net-basics"]),
    "broadcasting": ("Broadcasting", "The rules that let arrays of different shapes combine element by element.", ["tensor-ops"], []),
    "tensor-ops": ("Tensor operations", "Creating, indexing, reshaping and multiplying n-dimensional arrays (NumPy, PyTorch).", [], ["vectors", "matrix-multiplication"]),
    "tensor-internals": ("How a tensor library works inside", "Strides and views, loops over any shape, CPU and GPU kernels: what runs under a tensor op.", ["tensor-ops"], ["broadcasting"]),
    "training-loop": ("Training loop", "Forward pass, loss, backward pass, optimiser step, repeated.", ["autograd"], []),
    # maths
    "chain-rule": ("Chain rule", "The derivative of a function of a function is the product of their derivatives.", ["derivative"], []),
    "derivative": ("Derivative", "How fast a quantity changes when its input changes a little.", [], []),
    "integral": ("Integral", "Adding up infinitely many thin slices; the area under a curve.", ["derivative"], []),
    "vectors": ("Vectors", "Arrows and lists of numbers, added and scaled.", [], []),
    "span-basis": ("Span and basis", "All the points a set of vectors can reach, and the fewest vectors that reach them.", ["vectors"], []),
    "matrix-transform": ("Matrices as transformations", "A matrix as a rule that moves every vector in space.", ["span-basis"], []),
    "matrix-multiplication": ("Matrix multiplication", "Doing one transformation after another.", ["matrix-transform"], []),
    "dot-product": ("Dot product", "Multiplying matching entries and adding: how much two vectors point the same way.", ["vectors"], ["matrix-transform"]),
    "pdf-density": ("Probability density", "Why a continuous value has probability 0 at each point but a density.", ["probability-basics"], []),
    "geometry": ("Geometry", "Shapes, areas and angles (as used in Lockdown Math).", [], []),
    "gan": ("GANs", "A generator and a discriminator trained against each other.", ["neural-net-basics", "probability-basics"], []),
    "wasserstein": ("Wasserstein distance", "How much mass must move, and how far, to turn one distribution into another.", ["distributions"], []),
    # web pages
    "html-basics": ("HTML basics", "Elements and tags that give a page its structure.", [], []),
    "css-selectors": ("CSS selectors", "Picking which elements a style rule applies to.", ["html-basics"], []),
    "css-cascade": ("CSS cascade", "Which rule wins when several match: specificity, order, inheritance.", ["css-selectors"], []),
    "css-display": ("CSS display (block and inline)", "Whether an element takes its own line or flows in text.", ["css-selectors"], []),
    "css-box-model": ("CSS box model", "Content, padding, border and margin around every element.", ["css-selectors"], ["css-display"]),
    "flexbox": ("Flexbox", "Laying items out in a row or column that grows and shrinks.", ["css-box-model"], []),
    "css-grid": ("CSS grid", "Laying items out in rows and columns at once.", ["css-box-model"], ["flexbox"]),
    "html-forms": ("HTML forms", "Inputs, labels and buttons that send what a user typed.", ["html-basics"], ["css-box-model"]),
    "js-basics": ("JavaScript basics", "Variables, values and operators.", [], []),
    "js-conditionals": ("JavaScript conditionals", "Data types, comparisons and if/else.", ["js-basics"], []),
    "js-functions": ("JavaScript functions", "Naming a piece of code that takes inputs and returns a value.", ["js-basics"], []),
    "js-loops": ("JavaScript loops", "Repeating code while a condition holds or over a list.", ["js-conditionals"], []),
    "js-arrays": ("JavaScript arrays", "Ordered lists of values and their methods.", ["js-basics"], ["js-loops"]),
    "js-objects": ("JavaScript objects", "Named properties grouped into one value.", ["js-basics"], ["js-arrays"]),
    "debugging": ("Debugging", "Reading errors and using dev tools to find what went wrong.", ["js-basics"], []),
    "dom-events": ("DOM and events", "Changing the page from JavaScript and reacting to clicks and keys.", ["html-basics", "js-functions"], []),
    # shipping a web service
    "internet-basics": ("How the internet works", "Clients, servers, packets and routers: how a request gets from one computer to another.", [], []),
    "http": ("HTTP", "The request/response messages browsers and servers exchange.", ["internet-basics"], []),
    "dns": ("DNS", "Turning a name like example.com into an IP address.", ["internet-basics"], []),
    "https-certificates": ("HTTPS certificates", "How a site proves who it is and encrypts traffic (Let's Encrypt).", ["http", "dns"], []),
    "web-frameworks": ("Web frameworks", "Libraries (FastAPI, Django) that turn HTTP requests into calls to your code.", ["http", "python-basics"], []),
    "containers": ("Containers", "Packing an app with everything it needs so it runs the same anywhere (Docker).", ["command-line"], ["linux-basics"]),
    "reliability": ("Reliability", "Keeping a service up on purpose: error budgets, monitoring, on-call (SRE).", [], []),
    # tools
    "command-line": ("Command line", "Running programs and moving around files by typing commands.", [], []),
    "linux-basics": ("Linux basics", "Files, permissions, processes and packages on a Linux machine.", ["command-line"], []),
    "git-basics": ("Git basics", "Saving snapshots of a project and sharing them.", ["command-line"], []),
    "git-branching": ("Git branching", "Parallel lines of work and merging them back.", ["git-basics"], []),
    "vim": ("Vim and terminal editors", "Editing text fast from the keyboard, in the terminal.", [], ["command-line"]),
    "learning-science": ("Learning science", "What helps people remember and understand: retrieval, spacing, feedback.", [], []),
    "search": ("Search algorithms", "Exploring a graph of states to find a path (BFS, DFS, A*), as in CS50 AI.", [], []),
    # python
    "python-basics": ("Python basics", "Variables, functions, loops and data structures in Python.", [], []),
    "python-imports": ("Python imports", "Modules and packages, and how Python finds them.", ["python-basics"], []),
    "python-env": ("Python environments", "Keeping each project's packages separate (venv, uv).", ["python-basics"], []),
    "packaging": ("Packaging", "Turning code into an installable package with dependencies.", ["python-imports"], ["python-env"]),
    "regex": ("Regular expressions", "Patterns that match text.", [], []),
    # production
    "ml-testing": ("ML testing", "Tests for data, models and pipelines before and after shipping (the ML Test Score).", ["supervised-learning"], []),
    "drift-monitoring": ("Drift monitoring", "Watching live inputs and predictions for shifts away from training.", ["distributions"], ["classification-metrics", "psi"]),
    "model-documentation": ("Model documentation", "Model and data cards: what a model is for, how it was tested, where it fails.", [], []),
    "design-docs": ("Design docs", "Writing down a design and its trade-offs before building (design docs, ADRs).", [], []),
    "diagrams": ("Diagrams", "Drawing a system at a few zoom levels (the C4 model).", [], []),
    "documentation": ("Documentation", "Tutorials, how-tos, reference and explanation as four kinds of docs (Diátaxis).", [], []),
}

# merged ideas: old id -> kept id, with the reason
ALIASES = {
    "validation-set": ("train-test-split", "the same split, one part more; the train/test read teaches both"),
    "confusion-matrix": ("classification-metrics", "no read teaches it alone; every precision/recall read starts with it"),
    "decision-threshold": ("classification-metrics", "no read of its own; the threshold is taught with precision and recall"),
    "class-imbalance": ("classification-metrics", "no read and nothing needs it; it is why precision and recall exist"),
    "f1-score": ("classification-metrics", "no read of its own; F1 is the summary of precision and recall"),
    "mlp-blocks": ("transformer", "too fine: one read, nothing needs it, and it is part of every transformer block"),
    "llm-on-tables": ("tabular-foundation-models", "no read and nothing needs it; the tabular LLM reads teach tabular foundation models"),
    "gp-cost": ("gaussian-process", "too fine: one fact about Gaussian processes, nothing needs it"),
    "z-score": ("outlier-detection", "near-duplicate: same single teacher, same topic"),
    "editor": ("vim", "no teacher of its own (only an extra); vim is the editor on the map"),
    "clustering-pca": ("pca", "too coarse: clustering and PCA are separate ideas, so it is split into clustering and pca; old links go to pca, which its build and t-SNE meant"),
}

# ---------------------------------------------------------------- roads
ROADS = [
    ("ml", "Classical ML", "How a model learns rules from a table, and why it can fail on new data."),
    ("prob", "Probability and stats", "Reasoning about chance and evidence by hand: Bayes, distributions, intervals, tests, experiments and causal effects."),
    ("fc", "Forecasting", "Predicting the next value of a series, and saying how sure the forecast is."),
    ("gb", "Gradient boosting", "Many small trees, each one fitted to the errors the earlier ones left."),
    ("tab", "Tabular foundation models", "One model, pretrained on millions of made-up tables, that predicts on a new table in one pass."),
    ("maths", "Maths for ML", "Vectors, matrices, derivatives and chance, drawn as pictures before they are written as symbols."),
    ("dl", "Deep learning and LLMs", "How neural networks learn and how transformers turn tokens into text."),
    ("side", "Fine-tuning and newer LLM pieces", "Adapting a pretrained model (fine-tuning, LoRA, quantisation, distillation), newer parts of LLMs (KV cache, MoE, RoPE, Mamba, diffusion LMs) and agents."),
    ("pytorch", "Tensors and autograd from scratch", "What a tensor is, how autograd works, and PyTorch's core rebuilt one piece at a time."),
    ("sys", "ML systems at big companies", "Case studies of how large companies feed, train and serve their models in production."),
    ("mlops", "Production, MLOps and docs", "Keeping a model honest after it ships (monitoring, tests, model cards) and writing the design down."),
    ("deploy", "Shipping a web service", "How a request reaches your code: the internet, DNS, HTTPS, a small Python web service, containers and keeping it up."),
    ("web", "Web pages", "How a page is built: HTML, CSS and JavaScript in the browser, with games to practise."),
    ("python", "Python", "The language and its tooling: imports, environments and packaging."),
    ("git", "Shell, Git and editor", "The everyday tools around the code: the terminal, version control, a fast editor and how to keep learning."),
]

# ---------------------------------------------------------------- items
# id: {field: value, "why": reason}. Lists replace the old value.
ITEM_EDITS = {
    # roads
    "transformer-explainer": dict(road="dl", role="side", order=6.5, why="an attention/transformer explainer, not a tabular read; it sat as stop 1 of the tabular road"),
    "weng-attention": dict(road="dl", order=14.5, why="attention survey; belongs with the transformer reads"),
    "tab-ate-facure": dict(road="prob", why="causal inference intro; sits next to A/B tests and difference-in-differences"),
    "x-mdn-how-internet-works": dict(road="deploy", covers=["internet-basics"], why="new road; it teaches how the internet works, not HTTP"),
    "x-odin-how-web-works": dict(road="deploy", covers=["internet-basics", "http", "dns"], why="new road"),
    "x-mess-with-dns": dict(road="deploy", needs=["internet-basics"], why="new road; DNS needs the internet picture, not HTTP"),
    "x-dns-life-of-query": dict(road="deploy", needs=["internet-basics"], why="new road; DNS needs the internet picture, not HTTP"),
    "x-dns-hierarchy": dict(road="deploy", why="new road"),
    "x-letsencrypt": dict(road="deploy", role="side", why="new road; was an extra, so HTTPS had no teacher"),
    "x-cs50w-3": dict(road="deploy", why="new road (Django)"),
    "x-fastapi": dict(road="deploy", order=40, why="new road: the small Python web service"),
    "x-compose": dict(road="deploy", role="side", order=50, why="new road; was an extra, so containers had no teacher"),
    "x-sre-intro": dict(road="deploy", order=60, why="new road: keeping the service up"),
    "x-adr": dict(road="mlops", order=10, why="writing a design down; the old side road mixed it with LLM papers"),
    "x-design-docs": dict(road="mlops", order=11, why="as above"),
    "x-c4": dict(road="mlops", order=12, why="as above"),
    "x-diataxis": dict(road="mlops", order=13, why="as above"),
    "x-learning-opportunities": dict(road="git", why="a learning-habits repo; the LLM side road was the wrong home"),
    # order
    "mlu-train-test": dict(order=0.5, why="the split comes before trees, overfitting and bias/variance"),
    "goog-df-overfitting-pruning": dict(order=2.3, why="three stops shared order 2"),
    "homl-trees": dict(order=2.6, covers=["regression-tree", "pruning", "overfitting"], why="three stops shared order 2; it uses squared error, it does not teach loss functions (it also needs them)"),
    "mlu-linear-regression": dict(order=0.6, why="linear models first: loss functions and gradient descent are met here, before trees and boosting; it also stops a neural-network video being picked to teach loss functions"),
    "mlu-logistic-regression": dict(order=0.7, why="follows linear regression"),
    "gb-arogozhnikov-demo": dict(needs=["decision-tree", "regression-tree"], why="the demo boosts regression trees; without this the path showed it before regression trees"),
    # pytorch series: give it covers and its nine-part order
    "pytorch-intro": dict(order=101, covers=["tensor-internals"], why="had no covers, so no path could use it"),
    "pytorch-tensor": dict(order=102, covers=["tensor-internals"], needs=["tensor-ops"], why="had no covers"),
    "pytorch-memory": dict(order=103, covers=["tensor-internals"], needs=["tensor-ops"], why="had no covers"),
    "pytorch-nd-loops": dict(order=104, covers=["tensor-internals"], needs=["tensor-ops"], why="had no covers"),
    "pytorch-tensoriterator": dict(order=105, covers=["tensor-internals", "broadcasting"], needs=["tensor-ops"], why="had no covers"),
    "pytorch-simd": dict(order=106, covers=["tensor-internals"], needs=["tensor-ops"], why="had no covers"),
    "pytorch-reductions": dict(order=107, covers=["tensor-internals"], needs=["tensor-ops"], why="had no covers"),
    "pytorch-autograd": dict(order=108, covers=["autograd"], needs=["backprop", "tensor-internals"], why="had no covers"),
    "pytorch-gpu": dict(order=109, covers=["tensor-internals"], needs=["tensor-ops"], why="had no covers"),
    "ezyang-pytorch-internals": dict(order=110, covers=["tensor-internals", "autograd"], needs=["tensor-ops"], why="had no covers"),
    "hf-reflexive-agents": dict(covers=["llm-agents"], needs=["pretraining"], why="had no covers"),
    "stanford-cs329z": dict(covers=["llm-agents"], why="had no covers"),
    # forecasting order: every fc stop had order null
    "fpp3": dict(order=1, why="fc stops had no order"),
    "fpp3-acf-white-noise": dict(order=2, why="fc stops had no order"),
    "fpp3-simple-methods": dict(order=3, why="fc stops had no order"),
    "fpp3-residuals": dict(order=4, why="fc stops had no order"),
    "fpp3-accuracy": dict(order=5, why="fc stops had no order"),
    "fpp3-prediction-intervals": dict(order=6, why="fc stops had no order"),
    "fpp3-dist-accuracy": dict(order=7, why="fc stops had no order"),
    "fpp3-ses": dict(order=9, why="fc stops had no order"),
    "fpp3-holt": dict(order=10, why="fc stops had no order"),
    "fpp3-stationarity": dict(order=11, why="fc stops had no order"),
    "fpp3-arima": dict(order=12, needs=["autocorrelation"], why="ARIMA does not need exponential smoothing; fpp3 ch. 9 stands alone"),
    "skforecast-intro": dict(order=13, needs=["time-series-basics", "supervised-learning"], helps=["gradient-boosting"], why="it is about any regressor on lags, not boosting"),
    "tds-lightgbm-vs-four-week-average": dict(order=14, why="fc stops had no order"),
    "m5-winners-findings": dict(order=15, why="fc stops had no order"),
    "mlforecast-prob": dict(order=16, covers=["probabilistic-forecasts", "global-models"], needs=["global-models"], helps=["conformal-prediction"], why="a forecasting library page uses conformal intervals; it was the only stop teaching conformal prediction, so the conformal path ran through forecasting"),
    "tab-molnar-pretraining": dict(covers=["nll-scoring", "tabular-foundation-models"], helps=["pretraining"], why="it is about pretraining a tabular model on synthetic tables; as a teacher of LLM pre-training it pulled tabular chapters into the deep-learning path"),
    "x-karpathy-intro-llm": dict(role="stop", order=10.5, why="pre-training had no stop; this talk is the plain introduction to it"),
    "prob-conformal-allen": dict(role="stop", order=24.5, why="a from-the-ground-up conformal read; conformal prediction had no stop of its own"),
    "fpp3-tscv": dict(order=8, needs=["forecast-accuracy-metrics"], helps=["cross-validation"], why="fpp3 5.10 explains time-series CV on its own; ordinary CV helps"),
    "palomar-prices-returns": dict(order=20, why="fc stops had no order"),
    "palomar-temporal-structure": dict(order=21, why="fc stops had no order"),
    "riskhub-stylised-facts": dict(order=22, why="fc stops had no order"),
    "riskhub-garch": dict(order=23, why="fc stops had no order"),
    "tsfm-landscape-2026": dict(order=30, why="fc stops had no order"),
    # wrong needs
    "maarten-mamba": dict(needs=["transformer", "rnn"], why="Mamba does not need autocorrelation"),
    "x-3b1b-dl1": dict(needs=[], helps=["matrix-transform"], why="the first neural-network video works without linear algebra"),
    "tab-epicl": dict(needs=["tabular-foundation-models", "posterior-predictive", "epistemic-aleatoric"], helps=["gaussian-process", "copula", "elo-rating", "active-learning", "ate"], why="the paper uses copulas, Elo, active learning and ATE as examples; they help but do not gate it"),
    "prob-conformal-gentle": dict(needs=["train-test-split"], helps=["calibration", "confidence-intervals"], why="split conformal needs a held-out set, not calibration or cross-validation"),
    "sk-outlier-detection": dict(needs=["decision-tree", "outlier-detection"], helps=["random-forest"], why="isolation forest uses random trees, not a random forest"),
    "mlu-precision-recall": dict(needs=["supervised-learning"], why="precision and recall need no train/test split"),
    "mlu-roc-auc": dict(covers=["roc-auc"], needs=["classification-metrics"], why="it teaches ROC/AUC, which builds on precision and recall"),
    "sq-roc-auc": dict(covers=["roc-auc"], needs=["classification-metrics"], why="as above"),
    "setosa-pca": dict(covers=["pca"], needs=[], helps=["vectors"], why="PCA does not need linear regression"),
    "sq-pca": dict(covers=["pca", "eigenvectors"], needs=[], why="PCA does not need linear regression"),
    "islp-pca": dict(covers=["pca", "eigenvectors"], needs=[], helps=["linear-regression"], why="PCA does not need linear regression"),
    "naftali-kmeans": dict(covers=["clustering"], needs=[], why="clustering does not need supervised learning"),
    "naftali-dbscan": dict(covers=["clustering"], needs=["clustering"], why="split from clustering-pca"),
    "islp-clustering": dict(covers=["clustering", "choosing-k"], needs=[], why="split from clustering-pca"),
    "distill-tsne": dict(covers=["tsne"], needs=[], helps=["pca"], why="t-SNE is taught on its own; PCA helps"),
    # covers that a case study or paper only uses
    "gb-case-stripe-clusters": dict(covers=["xgboost", "gradient-boosting"], why="a fraud case study uses clustering, it does not teach it"),
    "gb-case-dropbox-dash": dict(covers=["xgboost"], why="does not teach supervised learning"),
    "gb-case-pinterest-ads": dict(covers=["gradient-boosting"], why="does not teach logistic regression"),
    "tab-tabicl": dict(covers=["tabular-foundation-models"], why="uses attention and embeddings, does not teach them"),
    # roles
    "x-3b1b-la": dict(role="extra", why="the whole series; its chapters are on the map as their own stops"),
    "x-3b1b-calc": dict(role="extra", why="the whole series; its chapters are on the map as their own stops"),
    "x-seeing-theory": dict(role="extra", why="the whole site; its chapters are on the map as their own stops"),
    "x-lilweng-wgan": dict(role="side", why="an article, was an extra, so GANs had no teacher"),
}

# ---------------------------------------------------------------- soft maths
# idea or item id -> (maths need, reason). A maths need stays hard only when the read
# cannot be followed without it. Kept hard: backprop -> chain-rule (backprop is the chain
# rule), lora -> low-rank (the paper is about a low-rank update).
SOFT_MATHS = {
    "pca": ("vectors", "the PCA reads show directions of spread with pictures; "
                       "vector algebra helps but is not needed"),
    "x-karpathy-micrograd": ("derivative", "the video builds the derivative from scratch "
                                           "as a slope before using it"),
}


def soften(entry, key):
    """Move each SOFT_MATHS need of this idea or item from needs to helps."""
    if key not in SOFT_MATHS:
        return
    need = SOFT_MATHS[key][0]
    if need in entry["needs"]:
        entry["needs"].remove(need)
        entry.setdefault("helps", []).append(need)


def reduce_hard(ideas):
    """Transitive reduction of needs. Returns the dropped (idea, need) pairs."""
    need = {i: set(v["needs"]) for i, v in ideas.items()}

    def anc(x, seen):
        for n in need[x]:
            if n not in seen:
                seen.add(n)
                anc(n, seen)
        return seen

    dropped = []
    for i, v in ideas.items():
        for n in list(v["needs"]):
            if any(n in anc(o, {o}) for o in v["needs"] if o != n):
                dropped.append((i, n))
    for i, n in dropped:
        ideas[i]["needs"].remove(n)
    return dropped


def main():
    v1_ids = [i["id"] for i in V1["ideas"]]
    v1_by = {i["id"]: i for i in V1["ideas"]}
    gone = [i for i in v1_ids if i not in IDEAS]
    assert sorted(gone) == sorted(ALIASES), (set(gone) ^ set(ALIASES))
    canon = {old: new for old, (new, _) in ALIASES.items()}

    ideas = {}
    for i, (name, d, needs, helps) in IDEAS.items():
        ideas[i] = {"id": i, "name": name, "def": d, "needs": list(needs), "helps": list(helps)}
        soften(ideas[i], i)
    for old, (new, _) in ALIASES.items():
        ideas[new].setdefault("aliases", []).append(old)
    for v in ideas.values():
        for n in v["needs"] + v["helps"]:
            assert n in ideas, (v["id"], n)
    dropped = reduce_hard(ideas)
    # a helpful edge already implied by the hard ones says nothing new
    need = {i: set(v["needs"]) for i, v in ideas.items()}

    def anc(x):
        out, st = set(), list(need[x])
        while st:
            n = st.pop()
            if n not in out:
                out.add(n)
                st += need[n]
        return out
    for v in ideas.values():
        a = anc(v["id"])
        v["helps"] = [h for h in v["helps"] if h not in a and h != v["id"]]
        if not v["helps"]:
            del v["helps"]

    roads = [{"id": r, "name": n, "q": q} for r, n, q in ROADS]
    assert {r["id"] for r in V1["roads"]} <= {r["id"] for r in roads}

    items = []
    for it in V1["items"]:
        o = dict(it)
        o["covers"] = list(dict.fromkeys(canon.get(c, c) for c in it.get("covers") or []))
        o["needs"] = list(dict.fromkeys(canon.get(c, c) for c in it.get("needs") or []))
        e = ITEM_EDITS.get(it["id"], {})
        for k, val in e.items():
            if k != "why":
                o[k] = val
        soften(o, it["id"])
        if not o.get("helps"):
            o.pop("helps", None)
        items.append(o)
    assert set(ITEM_EDITS) <= {i["id"] for i in items}

    out = {"schema": "reading-map/1", "title": V1["title"], "updated": "2026-12-11", "roads": roads,
           "ideas": list(ideas.values()), "idea_aliases": canon, "items": items}
    (ROOT / "map.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    # change log for the write-up
    edges_v1 = {(i["id"], n) for i in V1["ideas"] for n in i.get("needs", [])}
    edges_v2 = {(i["id"], n) for i in out["ideas"] for n in i["needs"]}
    helps_v2 = {(i["id"], n) for i in out["ideas"] for n in i.get("helps", [])}
    mapped = {(canon.get(a, a), canon.get(b, b)) for a, b in edges_v1}
    log = {
        "removed": sorted(e for e in mapped - edges_v2 - helps_v2 if e[0] != e[1]),
        "to_helpful": sorted(mapped & helps_v2),
        "added_hard": sorted(edges_v2 - mapped),
        "added_helpful": sorted(helps_v2 - mapped),
        "reduced": sorted(dropped),
        "aliases": {k: v for k, v in ALIASES.items()},
        "new_ideas": sorted(set(ideas) - set(v1_ids)),
        "renamed": sorted((i, v1_by[i]["name"], ideas[i]["name"]) for i in ideas if i in v1_by and v1_by[i]["name"] != ideas[i]["name"]),
        "item_edits": {k: v["why"] for k, v in ITEM_EDITS.items()},
        "soft_maths": sorted([a, need, why] for a, (need, why) in SOFT_MATHS.items()),
        "counts": {"v1": {"roads": len(V1["roads"]), "ideas": len(V1["ideas"]), "hard_edges": len(edges_v1)},
                   "v2": {"roads": len(roads), "ideas": len(ideas), "hard_edges": len(edges_v2), "helpful_edges": len(helps_v2), "aliases": len(canon)}},
    }
    (ROOT / "tools" / "map-v2-changes.json").write_text(json.dumps(log, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(log["counts"]), "reduced:", dropped)


if __name__ == "__main__":
    main()
