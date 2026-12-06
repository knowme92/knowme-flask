# KNOWME Studio — Python environment setup

The source project identifies its Python environment as `.venv315/` and includes CPython 3.15 bytecode caches. The Windows virtual environment itself is intentionally not embedded in this ZIP: virtual environments contain OS- and machine-specific paths and executables and must be created on the target Windows computer.

## Target version

- Python: **3.15.2 (64-bit)**
- Virtual environment folder: **`.venv315`**
- Dependencies: `requirements.txt`

## Create the environment on Windows

1. Install Python 3.15.2 (64-bit) and the Python Launcher (`py`).
2. Extract this ZIP and open the `knowme-flask` folder in PyCharm.
3. Open PowerShell in the project root and run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\setup_venv315.ps1
   ```

4. In PyCharm, open **Settings → Project → Python Interpreter → Add Interpreter → Existing**, then select `.venv315\Scripts\python.exe`.
5. Run `app.py`.

The `.gitignore` already excludes `.venv315/`, so the local virtual environment will not be committed as source code.
