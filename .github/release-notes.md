<!-- v0.9.0 -->
RaMa-Scene Explorer traces the supply chains behind a country's consumption, using EXIOBASE data for 2011, and lets you change one thing in that economy to see what follows.

- **Ask in plain words.** Open the page with `?ask=` and a model server you run, such as Ollama or vLLM. A question like "What if European car makers used 20% less steel?" becomes a view or a scenario. The model only picks names from the catalogue. The page's engine computes every number, and the panel lists the changes the model chose so you can check them. [How to set it up](https://github.com/simonvanlierde/ramascene-explorer/blob/main/docs/interface.md#ask)
- **Tools for browser agents.** In Chrome's WebMCP origin trial, the page offers an agent three tools: `find_names`, `show_view` and `run_whatif`. [WebMCP](https://github.com/simonvanlierde/ramascene-explorer/blob/main/docs/interface.md#webmcp)
- **The same scenarios from Python.** `pipeline/numpy_engine.py` runs browser scenarios with NumPy. It matches RaMa-Scene's published results to 5.5e-9 on all 155 scenarios. [Use the engine from Python](https://github.com/simonvanlierde/ramascene-explorer/blob/main/docs/browser-engine.md#use-the-engine-from-python)
- **A clearer replay.** In What if…, the new colour runs along each changing band, from where the flow is released to where it is consumed.

The [changelog](https://github.com/simonvanlierde/ramascene-explorer/blob/main/CHANGELOG.md#090---2026-12-01) lists every change, including the security headers and the data files that any site can now read.
