# Configurar Git
& "C:\Program Files\Git\bin\git.exe" -c user.name="sebasergesio" -c user.email="sebasergesio472@gmail.com" init

# Agregar todos los archivos
& "C:\Program Files\Git\bin\git.exe" add .

# Crear commit
& "C:\Program Files\Git\bin\git.exe" commit -m "Automatizar URL de GitHub Pages - eliminar inputs manuales"

# Configurar remoto GitHub
& "C:\Program Files\Git\bin\git.exe" remote add origin https://github.com/sebabergesio/monitoreo-calidad-aguas.git

# Subir al repositorio
& "C:\Program Files\Git\bin\git.exe" push -u origin main
