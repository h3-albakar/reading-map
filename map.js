// The map's data. One file, so the page also works when opened straight from disk.
// roads: in order. Each stop is one whole article. "side: true" hangs a stop off the one before it (goes deeper, optional).
// "deep: true" marks the original paper or graduate text at the end of a road.
// covers / needs: the ideas a read teaches and the ideas it assumes. The page uses them to draw "reads better after".
// A read in "elsewhere" sits on no road here, but a stop on this map builds on it.
window.MAP = {
  title: "Classical ML: trees, forests, boosting",
  ideas: {
    "decision-tree": "decision trees", "regression-tree": "regression trees", "overfitting": "overfitting",
    "pruning": "pruning", "bias-variance": "bias and variance", "train-test-split": "train / test split",
    "cross-validation": "cross-validation", "random-forest": "random forests", "bagging": "bagging",
    "oob-error": "out-of-bag error", "feature-importance": "feature importance", "boosting": "boosting",
    "gradient-boosting": "gradient boosting", "loss-functions": "loss functions", "gradient-descent": "gradient descent",
    "regularisation": "regularisation (L1, L2)", "xgboost": "XGBoost", "lightgbm": "LightGBM",
    "catboost": "CatBoost and categories", "tuning": "hyperparameter tuning", "linear-regression": "linear regression"
  },
  roads: [
    {
      id: "trees", name: "Trees and forests",
      q: "How a model learns rules from a table, why one tree overfits, and how many trees fix it.",
      stops: [
        {id: "mlu-decision-trees", title: "Decision Trees", author: "Jared Wilber, Lucía Santamaría (MLU-Explain)", url: "https://mlu-explain.github.io/decision-tree/", kind: "visual essay",
         covers: ["decision-tree", "overfitting", "pruning"], needs: [],
         why: "Where to start: a tree grows split by split while you scroll, and you see entropy and Gini do the choosing."},
        {id: "rozanov-regression-trees", title: "Regression Trees Explained", author: "Aleksei Rozanov", url: "https://alexxxroz.github.io/blog/regression-trees-explained.html", kind: "article",
         covers: ["regression-tree"], needs: ["decision-tree"],
         why: "The same idea for a number instead of a class: the tree carves the plane into regions and predicts each region's average."},
        {id: "goog-df-overfitting-pruning", title: "Overfitting and pruning (Decision Forests course)", author: "Google for Developers", url: "https://developers.google.com/machine-learning/decision-forests/overfitting-and-pruning", kind: "docs",
         covers: ["pruning", "overfitting"], needs: ["decision-tree"],
         why: "Why trees overfit by default, and the depth, leaf-size and pruning settings that stop it, in one place."},
        {id: "sk-cost-complexity-pruning", side: true, title: "Post pruning decision trees with cost complexity pruning", author: "scikit-learn docs", url: "https://scikit-learn.org/stable/auto_examples/tree/plot_cost_complexity_pruning.html", kind: "docs",
         covers: ["pruning"], needs: ["decision-tree", "overfitting"],
         why: "Run-it-yourself plots of the pruning strength against tree size and accuracy."},
        {build: true, title: "Build a decision tree from scratch", guides: [
          {title: "Build a Decision Tree in Python from Scratch", author: "Michael Attard (Inside Learning Machines)", url: "https://insidelearningmachines.com/build-a-decision-tree-in-python/"}]},
        {id: "mlu-bias-variance", title: "The Bias-Variance Tradeoff", author: "MLU-Explain", url: "https://mlu-explain.github.io/bias-variance/", kind: "visual essay",
         covers: ["bias-variance"], needs: ["overfitting"],
         why: "The idea behind 'don't grow the tree too deep', with fits you can watch wobble."},
        {id: "mlu-train-test", title: "Train, Test, and Validation Sets", author: "MLU-Explain", url: "https://mlu-explain.github.io/train-test-validation/", kind: "visual essay",
         covers: ["train-test-split"], needs: [],
         why: "Short and visual: the workflow every later read assumes."},
        {id: "mlu-cross-validation", title: "Cross-Validation", author: "Jared Wilber, Brent Werness (MLU-Explain)", url: "https://mlu-explain.github.io/cross-validation/", kind: "visual essay",
         covers: ["cross-validation"], needs: ["train-test-split", "overfitting"],
         why: "Animated k-fold and leave-one-out splits, and how the number of folds trades bias against variance."},
        {id: "mlu-random-forest", title: "Random Forest", author: "MLU-Explain", url: "https://mlu-explain.github.io/random-forest/", kind: "visual essay",
         covers: ["random-forest", "bagging"], needs: ["decision-tree", "bias-variance"],
         why: "The fix the decision-trees essay promises: many trees, each a little different, voting."},
        {id: "islp-ch8", title: "An Introduction to Statistical Learning (Python), chapter 8: Tree-Based Methods", author: "James, Witten, Hastie, Tibshirani, Taylor", url: "https://www.statlearning.com/", kind: "book chapter",
         covers: ["bagging", "random-forest", "oob-error", "boosting"], needs: ["decision-tree", "bias-variance"],
         why: "The standard textbook chapter, free from the authors. Section 8.2 is the payoff: why averaging trees cuts variance."},
        {id: "fastbook-ch9-trees", side: true, title: "fastbook, chapter 9: Tabular Modeling Deep Dive", author: "Jeremy Howard, Sylvain Gugger (fast.ai)", url: "https://github.com/fastai/fastbook/blob/master/09_tabular.ipynb", kind: "book chapter",
         covers: ["random-forest", "oob-error", "feature-importance"], needs: ["random-forest"],
         why: "How people use forests on a real dataset, with short working code. Stop where the neural network starts."},
        {id: "explained-rf-importance", title: "Beware Default Random Forest Importances", author: "Terence Parr, Kerem Turgutlu, Christopher Csiszar, Jeremy Howard (explained.ai)", url: "https://explained.ai/rf-importance/index.html", kind: "article",
         covers: ["feature-importance"], needs: ["random-forest"],
         why: "The default importance ranks a random column highly; permutation importance fixes it."},
        {build: true, title: "Build a random forest from scratch", guides: [
          {title: "Random forest classifier from scratch in Python", author: "Lior Sinai", url: "https://liorsinai.github.io/machine-learning/2020/09/29/random-forests.html"}]},
        {id: "breiman-rf-2001", deep: true, title: "Random Forests (2001)", author: "Leo Breiman", url: "https://www.stat.berkeley.edu/~breiman/randomforest2001.pdf", kind: "paper",
         covers: ["random-forest", "feature-importance"], needs: ["random-forest", "bias-variance"],
         why: "The original paper by the person who invented the method. The introduction and sections 1 to 3 carry it."},
        {id: "esl-ch15-rf", deep: true, title: "The Elements of Statistical Learning, chapter 15: Random Forests", author: "Trevor Hastie, Robert Tibshirani, Jerome Friedman", url: "https://hastie.su.domains/ElemStatLearn/", kind: "book chapter",
         covers: ["random-forest", "oob-error"], needs: ["random-forest", "bias-variance"],
         why: "The graduate version of the ISLP chapter, for the formulas: why adding trees does not overfit."}
      ]
    },
    {
      id: "boost", name: "Gradient boosting",
      q: "Many small trees, each one fitted to the errors the last ones left.",
      stops: [
        {id: "gb-arogozhnikov-demo", title: "Gradient Boosting explained [demonstration]", author: "Alex Rogozhnikov", url: "https://arogozhnikov.github.io/2016/06/24/gradient_boosting_explained.html", kind: "interactive",
         covers: ["boosting", "gradient-boosting"], needs: ["decision-tree"],
         why: "A warm-up you can click: trees are added one by one and the prediction surface bends."},
        {id: "explained-gb", title: "How to explain gradient boosting", author: "Terence Parr, Jeremy Howard (explained.ai)", url: "https://explained.ai/gradient-boosting/", kind: "article",
         covers: ["boosting", "gradient-boosting"], needs: ["decision-tree", "regression-tree"],
         why: "The map of a three-part series, with the idea in plain words before any algebra."},
        {id: "gb-explainedai-l2", title: "Gradient boosting: Distance to target", author: "Terence Parr, Jeremy Howard", url: "https://explained.ai/gradient-boosting/L2-loss.html", kind: "visual essay",
         covers: ["gradient-boosting"], needs: ["regression-tree", "loss-functions", "bias-variance"],
         why: "Boosting for squared error, one small tree at a time, with a picture of each step."},
        {id: "gb-explainedai-l1", side: true, title: "Gradient boosting: Heading in the right direction", author: "Terence Parr, Jeremy Howard", url: "https://explained.ai/gradient-boosting/L1-loss.html", kind: "visual essay",
         covers: ["gradient-boosting", "loss-functions"], needs: ["gradient-boosting"],
         why: "Why the next tree should chase the sign of the error, not its size, when the loss is absolute error."},
        {id: "gb-explainedai-descent", title: "Gradient boosting performs gradient descent", author: "Terence Parr, Jeremy Howard", url: "https://explained.ai/gradient-boosting/descent.html", kind: "visual essay",
         covers: ["gradient-boosting"], needs: ["gradient-descent", "loss-functions"],
         why: "The payoff of the series: boosting is gradient descent in prediction space."},
        {build: true, title: "Build gradient boosting from scratch", guides: [
          {title: "Gradient boosting deep dive", author: "Lewis Tunstall", url: "https://lewtun.github.io/hepml/lesson05_gradient-boosting-deep-dive"}]},
        {id: "gb-xgboost-docs-intro", title: "Introduction to Boosted Trees", author: "XGBoost developers", url: "https://xgboost.readthedocs.io/en/stable/tutorials/model.html", kind: "docs",
         covers: ["xgboost", "regularisation"], needs: ["gradient-boosting", "regularisation"],
         why: "The regularised objective and how a tree is scored, written by the people who built XGBoost."},
        {id: "gb-lightgbm-features", title: "LightGBM Features", author: "LightGBM developers", url: "https://lightgbm.readthedocs.io/en/latest/Features.html", kind: "docs",
         covers: ["lightgbm"], needs: ["gradient-boosting"],
         why: "Why LightGBM is fast, in plain language: histograms, leaf-wise growth, category splits."},
        {id: "gb-catboost-docs", title: "Transforming categorical features to numerical features", author: "CatBoost developers", url: "https://catboost.ai/docs/en/concepts/algorithm-main-stages_cat-to-numberic", kind: "docs",
         covers: ["catboost"], needs: ["gradient-boosting"],
         why: "How CatBoost turns categories into numbers without leaking the label, with a worked example."},
        {id: "gb-xgb-tuning-notes", title: "Notes on Parameter Tuning", author: "XGBoost developers", url: "https://xgboost.readthedocs.io/en/stable/tutorials/param_tuning.html", kind: "docs",
         covers: ["tuning"], needs: ["xgboost", "cross-validation"],
         why: "One short page that sorts the knobs into 'control complexity' and 'add randomness'."},
        {id: "xgboost-paper", deep: true, title: "XGBoost: A Scalable Tree Boosting System", author: "Tianqi Chen, Carlos Guestrin (2016)", url: "https://arxiv.org/abs/1603.02754", kind: "paper",
         covers: ["xgboost"], needs: ["gradient-boosting", "regularisation"],
         why: "Sections 2 and 3 carry the method; the rest is about making it fast."},
        {id: "gb-lightgbm-paper", deep: true, title: "LightGBM: A Highly Efficient Gradient Boosting Decision Tree", author: "Guolin Ke et al. (2017)", url: "https://papers.nips.cc/paper_files/paper/2017/hash/6449f44a102fde848669bdd9eb6b76fa-Abstract.html", kind: "paper",
         covers: ["lightgbm"], needs: ["xgboost"],
         why: "Two tricks that make boosting much faster. Sections 1 to 4."},
        {id: "gb-catboost-paper", deep: true, title: "CatBoost: unbiased boosting with categorical features", author: "Liudmila Prokhorenkova et al. (2018)", url: "https://arxiv.org/abs/1706.09516", kind: "paper",
         covers: ["catboost", "boosting"], needs: ["gradient-boosting"],
         why: "Names a quiet flaw in ordinary boosting (prediction shift) and fixes it by ordering the data."}
      ]
    }
  ],
  elsewhere: [
    {id: "mlu-linear-regression", title: "Linear Regression", author: "Jared Wilber (MLU-Explain)", url: "https://mlu-explain.github.io/linear-regression/", kind: "visual essay",
     covers: ["linear-regression", "loss-functions", "gradient-descent"], needs: [],
     why: "Drag the line, watch the error move, then run gradient descent live in the page."},
    {id: "explained-regularization", title: "A visual explanation for regularization of linear models", author: "Terence Parr (explained.ai)", url: "https://explained.ai/regularization/index.html", kind: "visual essay",
     covers: ["regularisation"], needs: ["linear-regression", "overfitting"],
     why: "L1 and L2 drawn as a diamond and a circle on the loss surface: why lasso gives exact zeros."}
  ]
};
