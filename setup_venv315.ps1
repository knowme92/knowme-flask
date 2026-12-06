$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

# KNOWME Studio targets the CPython 3.15 line. The latest stable patch is 3.15.2.
$pythonVersion = & py -3.15 -c "import sys; print('.'.join(map(str, sys.version_info[:3])))"
if ($LASTEXITCODE -ne 0) {
    throw "Python 3.15 was not found. Install Python 3.15.2 (64-bit) with the Python Launcher, then run this script again."
}
if ($pythonVersion.Trim() -ne "3.15.2") {
    throw "Found Python $($pythonVersion.Trim()). This setup is pinned to Python 3.15.2. Update Python 3.15, then run this script again."
}

$venvPython = Join-Path $PSScriptRoot ".venv315\Scripts\python.exe"
if (Test-Path -LiteralPath $venvPython) {
    $existingVersion = & $venvPython -c "import sys; print('.'.join(map(str, sys.version_info[:3])))"
    if ($LASTEXITCODE -ne 0 -or $existingVersion.Trim() -ne "3.15.2") {
        throw "The existing .venv315 is not using Python 3.15.2. Delete or rename .venv315, then run this script again."
    }
} else {
    & py -3.15 -m venv .venv315
    if ($LASTEXITCODE -ne 0) { throw "Could not create .venv315." }
}

& $venvPython -m pip install --upgrade pip
if ($LASTEXITCODE -ne 0) { throw "Could not upgrade pip in .venv315." }

& $venvPython -m pip install -r (Join-Path $PSScriptRoot "requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Could not install requirements.txt into .venv315." }

Write-Host "\nKNOWME Python environment is ready." -ForegroundColor Green
Write-Host "PyCharm interpreter: $venvPython"
Write-Host "Run configuration: select this interpreter and run app.py."
