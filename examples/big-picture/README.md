# The bug from the Big Picture

The two files that the agent on [The Big Picture](https://divine-benevolence.github.io/agents/big_picture.html) works on.
`invoice.py` rounds every line to a whole number before the tax, so the total is 19.2 instead of 18.42.

```bash
pip install pytest
python -m pytest -q --tb=short     # 1 failed: assert 19.2 == 18.42
```

Replace `round(qty * price)` with `qty * price` and run it again: 1 passed.
